package gql

import (
	"encoding/json"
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

// A fragment that spreads itself is invalid GraphQL, but it reaches the depth
// walk before validation would reject it — so the walk must terminate.
func TestCheckDocumentSurvivesRecursiveFragment(t *testing.T) {
	cfg := &config.GraphQL{MaxRootFields: 10, MaxDepth: 5, MaxFields: 500}
	const q = `{ a { ...F } } fragment F on T { b { ...F } }`
	done := make(chan struct{})
	go func() { _, _ = checkDocument(q, cfg); close(done) }()
	select {
	case <-done: // terminated; whether it errors is not the point
	case <-time.After(5 * time.Second):
		t.Fatal("checkDocument did not terminate on a recursive fragment")
	}
}
