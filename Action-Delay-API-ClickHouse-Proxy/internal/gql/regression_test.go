package gql

// Regression tests for the review pass. Each case here corresponds to a defect
// that shipped in the first cut of this package, so the comments say what went
// wrong rather than only what is asserted.

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"adp-proxy/internal/config"

	"github.com/labstack/echo/v4"
)

func TestDoSBypassAttempts(t *testing.T) {
	cfg := &config.GraphQL{MaxRootFields: 10, MaxDepth: 12, MaxFields: 500}

	// A: 600 aliased roots hidden inside an inline fragment.
	var sb strings.Builder
	sb.WriteString("{ ... on Query {")
	for i := 0; i < 600; i++ {
		fmt.Fprintf(&sb, ` a%d: workersDelay(from:"2025-07-01T00:00:00Z",to:"2025-07-02T00:00:00Z"){points{time avgRunLength}}`, i)
	}
	sb.WriteString("} }")
	if _, err := checkDocument(sb.String(), cfg); err == nil {
		t.Error("A: 600 roots inside an inline fragment were NOT rejected")
	} else {
		t.Logf("A rejected: %v", err)
	}

	// A2: same, via a named fragment spread at the root.
	var sb2 strings.Builder
	sb2.WriteString("{ ...R } fragment R on Query {")
	for i := 0; i < 600; i++ {
		fmt.Fprintf(&sb2, ` b%d: workersDelay(from:"x",to:"y"){points{time}}`, i)
	}
	sb2.WriteString("}")
	if _, err := checkDocument(sb2.String(), cfg); err == nil {
		t.Error("A2: 600 roots via named fragment were NOT rejected")
	} else {
		t.Logf("A2 rejected: %v", err)
	}

	// B: exponential fragment DAG — 40 fragments each spreading the next twice.
	var b strings.Builder
	b.WriteString("{ ...F0 }")
	for i := 0; i < 40; i++ {
		fmt.Fprintf(&b, " fragment F%d on Q { ...F%d ...F%d }", i, i+1, i+1)
	}
	b.WriteString(" fragment F40 on Q { x }")
	doc := b.String()
	t.Logf("B document is %d bytes", len(doc))

	done := make(chan error, 1)
	start := time.Now()
	go func() { _, err := checkDocument(doc, cfg); done <- err }()
	select {
	case err := <-done:
		// Rejection is the real assertion: the memoised count saturates well
		// past MaxRootFields, so this is deterministic. The timeout below is
		// only a backstop against a regression to exponential expansion.
		if err == nil {
			t.Error("B: exponential fragment DAG was accepted")
		}
		t.Logf("B rejected in %v: %v", time.Since(start), err)
	case <-time.After(5 * time.Second):
		t.Fatal("B: exponential fragment DAG did not terminate in 5s — still vulnerable")
	}

	// C: a legitimate query must still pass.
	ok := `{ workersDelay(from:"2025-07-01T00:00:00Z",to:"2025-07-01T03:00:00Z") { ...S } }
	       fragment S on WorkersDelaySeries { tier points { ...P } }
	       fragment P on WorkersDelayPoint { time avgRunLength }`
	if _, err := checkDocument(ok, cfg); err != nil {
		t.Errorf("C: legitimate fragment query rejected: %v", err)
	}
}

func TestFragmentsProduceSameSQL(t *testing.T) {
	const from, to = "2025-07-01T00:00:00Z", "2025-07-01T03:00:00Z"
	base := `{ workersDelay(from:"` + from + `", to:"` + to + `") { tier points { time jobName avgRunLength medianRunLength } } }`

	cases := map[string]string{
		"plain": base,
		"fragment inside points": `{ workersDelay(from:"` + from + `", to:"` + to + `") { tier points { time jobName ...P } } }
			fragment P on WorkersDelayPoint { avgRunLength medianRunLength }`,
		"fragment on series": `{ workersDelay(from:"` + from + `", to:"` + to + `") { ...S } }
			fragment S on WorkersDelaySeries { tier points { time jobName avgRunLength medianRunLength } }`,
		"inline fragment": `{ workersDelay(from:"` + from + `", to:"` + to + `") { tier points { time jobName ... on WorkersDelayPoint { avgRunLength medianRunLength } } } }`,
		"nested fragments": `{ workersDelay(from:"` + from + `", to:"` + to + `") { ...S } }
			fragment S on WorkersDelaySeries { tier points { ...P } }
			fragment P on WorkersDelayPoint { time jobName ...Q }
			fragment Q on WorkersDelayPoint { avgRunLength medianRunLength }`,
		"duplicate selections": `{ workersDelay(from:"` + from + `", to:"` + to + `") { tier points { time jobName avgRunLength avgRunLength medianRunLength avgRunLength } } }`,
	}

	s, fe := newSchema(t)
	fe.sql = nil
	mustRun(t, s, base)
	want := fe.last()
	t.Logf("baseline SQL: %s", want)

	for name, q := range cases {
		t.Run(name, func(t *testing.T) {
			s2, fe2 := newSchema(t)
			res := run(t, s2, q)
			if len(res.Errors) > 0 {
				t.Fatalf("errors: %v", res.Errors)
			}
			if got := fe2.last(); got != want {
				t.Errorf("SQL differs from the expanded form:\n got: %s\nwant: %s", got, want)
			}
		})
	}
}

func TestErrorHashForcesRawTier(t *testing.T) {
	const wide = `from:"2025-04-01T00:00:00Z", to:"2025-06-30T00:00:00Z"` // 90d -> would be m30

	cases := []struct {
		name, query, wantTier, wantTable string
	}{
		{"selected", `{ apiErrors(` + wide + `) { tier table points { time errorHash countErrors } } }`, "raw", "api_errors"},
		{"filtered only", `{ apiErrors(` + wide + `, errorHash:["h1"]) { tier table points { time countErrors } } }`, "raw", "api_errors"},
		{"untouched still rolls up", `{ apiErrors(` + wide + `) { tier table points { time countErrors } } }`, "m30", "api_errors_mv_30_mins"},
		{"other dim still rolls up", `{ apiErrors(` + wide + `) { tier table points { time jobName countErrors } } }`, "m30", "api_errors_mv_30_mins"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s, fe := newSchema(t)
			res := mustRun(t, s, tc.query)
			if got := firstField(res, "tier"); got != tc.wantTier {
				t.Errorf("tier: got %v want %q", got, tc.wantTier)
			}
			if got := firstField(res, "table"); got != tc.wantTable {
				t.Errorf("table: got %v want %q", got, tc.wantTable)
			}
			if !strings.Contains(fe.last(), "FROM `"+tc.wantTable+"`") {
				t.Errorf("SQL hit the wrong table: %s", fe.last())
			}
			// The raw tier must compute count() rather than merging a state that
			// only exists on the rollup.
			if tc.wantTier == "raw" && strings.Contains(fe.last(), "countMerge") {
				t.Errorf("raw tier used a merge combinator: %s", fe.last())
			}
		})
	}
}

func TestEmptyFilterMatchesNothing(t *testing.T) {
	// A cleared Grafana multi-select sends `[]`. That means "match nothing", not
	// "no filter" — returning every job would be the widest possible query when
	// the caller asked for the narrowest.
	t.Run("resolver returns empty without querying", func(t *testing.T) {
		s, fe := newSchema(t)
		res := mustRun(t, s, `{ workersDelay(from:"2025-07-01T00:00:00Z", to:"2025-07-01T03:00:00Z", jobName:[]) { tier points { time avgRunLength } } }`)
		if len(fe.sql) != 0 {
			t.Errorf("a provably empty result still hit ClickHouse: %s", fe.last())
		}
		if pts := pointsOf(res, "workersDelay"); len(pts) != 0 {
			t.Errorf("points: got %d want 0", len(pts))
		}
	})

	t.Run("an omitted filter does not restrict", func(t *testing.T) {
		s, fe := newSchema(t)
		mustRun(t, s, `{ workersDelay(from:"2025-07-01T00:00:00Z", to:"2025-07-01T03:00:00Z") { points { time avgRunLength } } }`)
		if len(fe.sql) == 0 {
			t.Fatal("no query was issued")
		}
		if strings.Contains(fe.last(), "1 = 0") {
			t.Errorf("an omitted filter must not restrict, got: %s", fe.last())
		}
	})

	// The SQL builder must still render the false predicate correctly on its
	// own, independent of the resolver's short-circuit.
	t.Run("sql builder renders a false predicate", func(t *testing.T) {
		cfg := testCfg(t)
		s, err := Build(cfg, NewResolver(cfg, &fakeExec{}))
		if err != nil {
			t.Fatal(err)
		}
		plan := planFor(t, cfg, s, "workersDelay")
		q, err := buildFamilySQL(plan, []string{"time", "avgRunLength"},
			map[string][]string{"jobName": {}}, 0, 3600, "job_runs", "run_time", 1, false)
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(q.sql, "1 = 0") {
			t.Errorf("expected a false predicate, got: %s", q.sql)
		}
	})
}

func TestNonPostIsRejected(t *testing.T) {
	cfg := testCfg(t)
	s, err := Build(cfg, NewResolver(cfg, &fakeExec{}))
	if err != nil {
		t.Fatal(err)
	}
	e := echo.New()
	e.HideBanner = true
	NewHandler(s, &cfg.GraphQL).Register(e)

	// Exactly how main.go orders it: gql first, then the proxy catch-all. Echo
	// backtracks to an any-method route when a matched node has no handler for
	// the method, so without claiming every method these would be forwarded to
	// ClickHouse as SQL.
	reached := false
	e.Any("/*", func(c echo.Context) error {
		reached = true
		return c.String(http.StatusOK, "proxied to clickhouse")
	})

	for _, m := range []string{http.MethodGet, http.MethodPut, http.MethodDelete, http.MethodPatch} {
		t.Run(m, func(t *testing.T) {
			reached = false
			req := httptest.NewRequest(m, "/api/internal/graphql", strings.NewReader(""))
			rec := httptest.NewRecorder()
			e.ServeHTTP(rec, req)

			if reached {
				t.Error("request was forwarded to the ClickHouse proxy handler")
			}
			if rec.Code != http.StatusMethodNotAllowed {
				t.Errorf("status: got %d want 405", rec.Code)
			}
			if got := rec.Header().Get("Allow"); got != http.MethodPost {
				t.Errorf("Allow: got %q want POST", got)
			}
		})
	}

	// POST must still work through the same registration.
	req := httptest.NewRequest(http.MethodPost, "/api/internal/graphql",
		strings.NewReader(`{"query":"{ __typename }"}`))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Errorf("POST status: got %d want 200 (%s)", rec.Code, rec.Body.String())
	}
}

// planFor rebuilds one family's plan, which the schema does not retain.
func planFor(t *testing.T, cfg *config.Config, s *Schema, name string) *familyPlan {
	t.Helper()
	for i := range cfg.Families {
		if lowerFirst(cfg.Families[i].Name) != name {
			continue
		}
		plan, _, err := s.buildFamily(&cfg.Families[i], NewResolver(cfg, &fakeExec{}))
		if err != nil {
			t.Fatalf("build plan for %s: %v", name, err)
		}
		return plan
	}
	t.Fatalf("no family named %s", name)
	return nil
}

// `time` is non-null, so a value the scalar cannot serialize does not degrade to
// one bad field — it nulls the whole response. Failing loudly with the offending
// value is more useful than a null series with no explanation.
func TestBucketTimestampParsing(t *testing.T) {
	for _, in := range []string{
		"2025-07-01 00:00:00",
		"2025-07-01 00:00:00.000",
		"2025-07-01T00:00:00Z",
	} {
		if _, err := parseCHTime(in); err != nil {
			t.Errorf("parseCHTime(%q): %v", in, err)
		}
	}
	for _, bad := range []any{"not a time", "", 12345, nil} {
		if _, err := parseCHTime(bad); err == nil {
			t.Errorf("parseCHTime(%v) should have failed", bad)
		}
	}

	// A row carrying an unparseable bucket must surface as a GraphQL error
	// naming the value, not as a silent null series.
	cfg := testCfg(t)
	fe := &fakeExec{body: `{"data":[{"t":"31/07/2025","avgRunLength":1}]}`}
	s, err := Build(cfg, NewResolver(cfg, fe))
	if err != nil {
		t.Fatal(err)
	}
	res := run(t, s, `{ workersDelay(from:"2025-07-01T00:00:00Z", to:"2025-07-01T01:00:00Z") { points { time avgRunLength } } }`)
	if len(res.Errors) == 0 {
		t.Fatal("expected an error for an unparseable bucket timestamp")
	}
	if !strings.Contains(res.Errors[0].Message, "31/07/2025") {
		t.Errorf("error should name the offending value: %v", res.Errors[0].Message)
	}
}
