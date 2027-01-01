package gql

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"adp-proxy/internal/config"

	"github.com/labstack/echo/v4"
)

func newTestServer(t *testing.T) (*echo.Echo, *config.Config, *fakeExec) {
	t.Helper()
	cfg := testCfg(t)
	fe := &fakeExec{}
	s, err := Build(cfg, NewResolver(cfg, fe))
	if err != nil {
		t.Fatalf("build schema: %v", err)
	}
	e := echo.New()
	e.HideBanner = true
	NewHandler(s, &cfg.GraphQL).Register(e)
	return e, cfg, fe
}

func post(t *testing.T, e *echo.Echo, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, "/api/internal/graphql", strings.NewReader(body))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	return rec
}

func postQuery(t *testing.T, e *echo.Echo, query string) *httptest.ResponseRecorder {
	t.Helper()
	b, err := json.Marshal(request{Query: query})
	if err != nil {
		t.Fatal(err)
	}
	return post(t, e, string(b))
}

func TestHandlerServesQuery(t *testing.T) {
	e, _, fe := newTestServer(t)
	rec := postQuery(t, e, `{ workersDelay(from:"2025-07-01T00:00:00Z", to:"2025-07-01T01:00:00Z") { tier points { time avgRunLength } } }`)
	if rec.Code != http.StatusOK {
		t.Fatalf("status: got %d want 200 (%s)", rec.Code, rec.Body.String())
	}
	if !strings.Contains(rec.Body.String(), `"tier":"raw"`) {
		t.Errorf("unexpected body: %s", rec.Body.String())
	}
	if len(fe.sql) != 1 {
		t.Errorf("expected exactly one ClickHouse query, got %d", len(fe.sql))
	}
}

func TestHandlerIntrospectionWorks(t *testing.T) {
	e, _, _ := newTestServer(t)
	rec := postQuery(t, e, `{ __schema { queryType { name } } }`)
	if rec.Code != http.StatusOK {
		t.Fatalf("status: got %d want 200", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), `"name":"Query"`) {
		t.Errorf("introspection did not return the Query type: %s", rec.Body.String())
	}
}

// Each root field is its own ClickHouse query, so breadth — not depth — is the
// cost that has to be capped on a public endpoint.
func TestHandlerRejectsTooManyRootFields(t *testing.T) {
	e, cfg, fe := newTestServer(t)
	var sb strings.Builder
	sb.WriteString("{")
	for i := 0; i <= cfg.GraphQL.MaxRootFields; i++ {
		sb.WriteString(strings.Replace(
			`aN: workersDelay(from:"2025-07-01T00:00:00Z", to:"2025-07-01T01:00:00Z") { points { time avgRunLength } } `,
			"aN", "a"+strconv.Itoa(i), 1))
	}
	sb.WriteString("}")

	rec := postQuery(t, e, sb.String())
	if rec.Code != http.StatusBadRequest {
		t.Errorf("status: got %d want 400", rec.Code)
	}
	if len(fe.sql) != 0 {
		t.Errorf("rejected query still hit ClickHouse %d times", len(fe.sql))
	}
	if !strings.Contains(rec.Body.String(), "root fields") {
		t.Errorf("unhelpful error: %s", rec.Body.String())
	}
}

func TestHandlerRejectsBatchedQueries(t *testing.T) {
	e, _, fe := newTestServer(t)
	rec := post(t, e, `[{"query":"{ __typename }"},{"query":"{ __typename }"}]`)
	if rec.Code != http.StatusBadRequest {
		t.Errorf("status: got %d want 400", rec.Code)
	}
	if !strings.Contains(rec.Body.String(), "batched") {
		t.Errorf("unhelpful error: %s", rec.Body.String())
	}
	if len(fe.sql) != 0 {
		t.Error("batched request reached ClickHouse")
	}
}

func TestHandlerRejectsOversizedBody(t *testing.T) {
	e, cfg, _ := newTestServer(t)
	// Pad a valid query past the limit with a long comment.
	pad := strings.Repeat("x", int(cfg.GraphQL.MaxBodyBytes)+100)
	rec := postQuery(t, e, "{ __typename } # "+pad)
	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Errorf("status: got %d want 413", rec.Code)
	}
}

func TestHandlerRejectsMutations(t *testing.T) {
	e, _, _ := newTestServer(t)
	rec := postQuery(t, e, `mutation { workersDelay(from:"2025-07-01T00:00:00Z", to:"2025-07-01T01:00:00Z") { tier } }`)
	if rec.Code != http.StatusBadRequest {
		t.Errorf("status: got %d want 400 (%s)", rec.Code, rec.Body.String())
	}
}

func TestHandlerBadInputShapes(t *testing.T) {
	e, _, _ := newTestServer(t)
	cases := map[string]struct {
		body string
		want int
	}{
		"not json":        {`not json at all`, http.StatusBadRequest},
		"missing query":   {`{"variables":{}}`, http.StatusBadRequest},
		"unparseable gql": {`{"query":"{ this is not ("}`, http.StatusBadRequest},
	}
	for name, tc := range cases {
		t.Run(name, func(t *testing.T) {
			rec := post(t, e, tc.body)
			if rec.Code != tc.want {
				t.Errorf("status: got %d want %d (%s)", rec.Code, tc.want, rec.Body.String())
			}
			// Every failure path must still speak GraphQL's error envelope.
			var envelope struct {
				Errors []struct {
					Message string `json:"message"`
				} `json:"errors"`
			}
			if err := json.Unmarshal(rec.Body.Bytes(), &envelope); err != nil {
				t.Fatalf("response is not JSON: %s", rec.Body.String())
			}
			if len(envelope.Errors) == 0 || envelope.Errors[0].Message == "" {
				t.Errorf("no error message in envelope: %s", rec.Body.String())
			}
		})
	}
}

func TestCheckDocumentDepth(t *testing.T) {
	cfg := &config.GraphQL{MaxRootFields: 10, MaxDepth: 3, MaxFields: 500}
	if _, err := checkDocument(`{ a { b { c { d { e } } } } }`, cfg); err == nil {
		t.Error("expected a depth error")
	}
	if _, err := checkDocument(`{ a { b } }`, cfg); err != nil {
		t.Errorf("unexpected error: %v", err)
	}
}

// graphql-go checks a whole document before any limit of ours applies to it. Some documents
// take it minutes, and a fragment that uses itself ends the program, so none may reach it.
func TestExpensiveDocuments(t *testing.T) {
	const args = `(from:"2025-07-01T00:00:00Z", to:"2025-07-01T01:00:00Z")`
	series := func(fields string) string { return "{ workersDelay" + args + " { " + fields + " } }" }
	nested := strings.Repeat("[", 500) + strings.Repeat("]", 500)
	e, _, fe := newTestServer(t)
	for name, test := range map[string]struct{ query, want string }{
		"circular fragment":     {`{ ...a } fragment a on Query { ...a }`, "too many fields"},
		"circle of two":         {series("...a") + ` fragment a on WorkersDelaySeries { ...b } fragment b on WorkersDelaySeries { ...a }`, "too many fields"},
		"unused circle":         {`{ __typename } fragment a on Query { ...a }`, "too many fields"},
		"two of one name":       {`{ ...a } fragment a on Query { ...a } fragment a on Query { __typename }`, "is there twice"},
		"missing fragment":      {series("...a"), "is missing"},
		"many fragments":        {series("tier") + strings.Repeat(" fragment a on Query { __typename }", 10), "operations and fragments"},
		"type definitions":      {`type A { a: Int }`, "only queries and fragments"},
		"many variables":        {`query(` + strings.Repeat("$a:Int ", 1000) + `) { __typename }`, "too many variables"},
		"nested default":        {`query($a: Int = ` + nested + `) { __typename }`, "single values"},
		"nested list":           {`{ workersDelay(jobName: ` + nested + `) { tier } }`, "single values"},
		"object":                {`{ workersDelay(jobName: {a: 1}) { tier } }`, "can't be an object"},
		"object in list":        {`{ workersDelay(jobName: [{a: 1}]) { tier } }`, "single values"},
		"long list":             {`{ workersDelay(jobName: [` + strings.Repeat("1,", 1000) + `]) { tier } }`, "too many variables"},
		"many arguments":        {`{ workersDelay(` + strings.Repeat("a:1 ", 1000) + `) { tier } }`, "too many variables"},
		"repeated arguments":    {series(strings.Repeat("tier(a:1) ", 100)), "only top-level fields"},
		"arguments in fragment": {series("...a") + ` fragment a on WorkersDelaySeries { ` + strings.Repeat("tier(a:1) ", 100) + `}`, "only top-level fields"},
		"directives":            {series("tier @a"), "directives"},
		"introspection circle":  {`{ __schema { types { fields { type { fields { name } } } } } }`, "inside itself"},
		"deep":                  {strings.Repeat("{a", 10000), "longer than"},
		"many lines":            {strings.Repeat("\n", 1000) + series("tier"), "lines"},
	} {
		start := time.Now()
		rec := postQuery(t, e, test.query)
		if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), test.want) {
			t.Errorf("%s: got %d %.200s, want 400 with %q", name, rec.Code, rec.Body.String(), test.want)
		}
		if took := time.Since(start); took > time.Second {
			t.Errorf("%s: took %v", name, took)
		}
	}
	if len(fe.sql) != 0 {
		t.Errorf("ClickHouse was asked %d times", len(fe.sql))
	}
}

func TestLongChecksWaitForAPlace(t *testing.T) {
	cfg := testCfg(t)
	h := NewHandler(&Schema{}, &cfg.GraphQL)
	for range maxChecks {
		h.checks <- struct{}{}
	}
	gone, leave := context.WithCancel(t.Context())
	leave()
	if _, _, err := h.check(gone, "{ __typename }"+strings.Repeat(" ", longQuery)); !errors.Is(err, errManyChecks) {
		t.Errorf("a long query: got %v, want errManyChecks", err)
	}
	if _, _, err := h.check(t.Context(), "{"); err == nil || errors.Is(err, errManyChecks) {
		t.Errorf("a short query: got %v, want it checked although all places are taken", err)
	}
}
