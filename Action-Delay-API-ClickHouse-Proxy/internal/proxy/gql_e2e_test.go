//go:build e2e

// End-to-end suite for the GraphQL endpoint: stands it in front of a real
// ClickHouse and checks the things a fake executor cannot. Every generated
// aggregate has to be type-correct against real column types, ClickHouse's JSON
// encoding has to survive the trip into GraphQL scalars, and the tier decision
// has to produce the same numbers whichever table answers.
// Run it with `make test-e2e`.
package proxy

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"adp-proxy/internal/config"
	"adp-proxy/internal/gql"
	"adp-proxy/internal/obs"
	"adp-proxy/internal/rewrite"

	"github.com/labstack/echo/v4"
)

// gqlResult is the response envelope, decoded loosely so a test can assert on
// whichever field it cares about.
type gqlResult struct {
	Data   map[string]json.RawMessage `json:"data"`
	Errors []struct {
		Message string `json:"message"`
	} `json:"errors"`
}

type seriesResult struct {
	Tier            string           `json:"tier"`
	IntervalMinutes int              `json:"intervalMinutes"`
	Table           string           `json:"table"`
	Points          []map[string]any `json:"points"`
}

func newGQLServer(t *testing.T, base string) *echo.Echo {
	t.Helper()
	cfg, err := config.Load("../../config.yaml")
	if err != nil {
		t.Fatalf("load config: %v", err)
	}
	cfg.ClickHouse.Upstream = base
	p, err := New(cfg, rewrite.New(cfg), obs.Noop())
	if err != nil {
		t.Fatalf("new proxy: %v", err)
	}
	schema, err := gql.Build(cfg, gql.NewResolver(cfg, p))
	if err != nil {
		t.Fatalf("build schema: %v", err)
	}
	e := echo.New()
	e.HideBanner = true
	gql.NewHandler(schema, &cfg.GraphQL).Register(e)
	return e
}

// gqlQuery runs one query and fails on any GraphQL error, returning the named
// root field decoded as a series.
func gqlQuery(t *testing.T, e *echo.Echo, field, query string) seriesResult {
	t.Helper()
	body, _ := json.Marshal(map[string]string{"query": query})
	req := httptest.NewRequest(http.MethodPost, "/api/internal/graphql", strings.NewReader(string(body)))
	req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status %d: %s", rec.Code, rec.Body.String())
	}
	var res gqlResult
	if err := json.Unmarshal(rec.Body.Bytes(), &res); err != nil {
		t.Fatalf("decode response: %v\nbody: %s", err, rec.Body.String())
	}
	if len(res.Errors) > 0 {
		t.Fatalf("graphql errors: %v\nquery: %s", res.Errors[0].Message, query)
	}
	var out seriesResult
	if err := json.Unmarshal(res.Data[field], &out); err != nil {
		t.Fatalf("decode %s: %v", field, err)
	}
	return out
}

func TestE2EGraphQL(t *testing.T) {
	client := &http.Client{Timeout: 30 * time.Second}
	base := chBase()
	if !chReachable(client, base) {
		t.Skipf("ClickHouse not reachable at %s; run: make test-e2e", base)
	}
	setupSchema(t, client, base)
	createUser(t, client, base)
	e := newGQLServer(t, base)

	const short = `from:"2025-07-01T00:00:00Z", to:"2025-07-01T06:00:00Z"`
	const long = `from:"2025-07-01T00:00:00Z", to:"2025-09-29T00:00:00Z"`

	// The seed writes one row per hour with a constant run_length per job, so
	// every aggregate is exact and identical whichever tier computes it.
	t.Run("every aggregate is type-correct on the raw tier", func(t *testing.T) {
		got := gqlQuery(t, e, "workersDelay", `{ workersDelay(`+short+`, jobName:["jobA"]) {
			tier table intervalMinutes
			points { time jobName avgRunLength minRunLength maxRunLength medianRunLength p90RunLength p99RunLength
			         avgResponseLatency minResponseLatency maxResponseLatency medianResponseLatency } } }`)

		if got.Tier != "raw" {
			t.Errorf("tier: got %q want raw", got.Tier)
		}
		if len(got.Points) == 0 {
			t.Fatal("no points returned")
		}
		for _, want := range []struct {
			field string
			value float64
		}{
			{"avgRunLength", 100}, {"minRunLength", 100}, {"maxRunLength", 100}, {"medianRunLength", 100},
			{"p90RunLength", 100}, {"p99RunLength", 100},
			{"avgResponseLatency", 100}, {"minResponseLatency", 100}, {"maxResponseLatency", 100},
		} {
			v, ok := got.Points[0][want.field]
			if !ok || v == nil {
				t.Errorf("%s: missing or null — check ClickHouse's JSON encoding for that column type", want.field)
				continue
			}
			if f, ok := v.(float64); !ok || f != want.value {
				t.Errorf("%s: got %v want %v", want.field, v, want.value)
			}
		}
	})

	// This is the check that could never run before: the merge combinators have
	// to match the AggregateFunction state types the MVs actually declare.
	t.Run("every merge combinator is type-correct on the mv tier", func(t *testing.T) {
		got := gqlQuery(t, e, "workersDelay", `{ workersDelay(`+long+`, jobName:["jobA"]) {
			tier table
			points { time avgRunLength minRunLength maxRunLength medianRunLength p90RunLength p99RunLength
			         avgResponseLatency minResponseLatency maxResponseLatency medianResponseLatency } } }`)

		if got.Tier == "raw" {
			t.Fatalf("expected a rollup tier for a 90-day range, got %q", got.Tier)
		}
		if !strings.Contains(got.Table, "_mv_") {
			t.Errorf("table: got %q, expected a materialized view", got.Table)
		}
		if len(got.Points) == 0 {
			t.Fatal("no points returned")
		}
		// medianRunLength exercises quantilesMerge against a quantilesState
		// column — the combinator that replaced medianMerge.
		for field, want := range map[string]float64{
			"avgRunLength": 100, "minRunLength": 100, "maxRunLength": 100, "medianRunLength": 100,
			"p90RunLength": 100, "p99RunLength": 100,
		} {
			v, ok := got.Points[0][field]
			if !ok || v == nil {
				t.Errorf("%s: missing or null on the MV tier", field)
				continue
			}
			if f, ok := v.(float64); !ok || f != want {
				t.Errorf("%s: got %v want %v", field, v, want)
			}
		}
	})

	t.Run("raw and mv tiers agree", func(t *testing.T) {
		raw := gqlQuery(t, e, "workersDelay", `{ workersDelay(`+short+`, jobName:["jobB"]) {
			tier points { avgRunLength medianRunLength } } }`)
		mv := gqlQuery(t, e, "workersDelay", `{ workersDelay(`+long+`, jobName:["jobB"]) {
			tier points { avgRunLength medianRunLength } } }`)

		if raw.Tier != "raw" || mv.Tier == "raw" {
			t.Fatalf("expected raw then rollup, got %q and %q", raw.Tier, mv.Tier)
		}
		for _, f := range []string{"avgRunLength", "medianRunLength"} {
			if raw.Points[0][f] != mv.Points[0][f] {
				t.Errorf("%s differs between tiers: raw=%v mv=%v", f, raw.Points[0][f], mv.Points[0][f])
			}
		}
	})

	// The seed excludes non-Deployed rows from the MVs, so the status filter has
	// to be applied on raw and omitted on the rollup for the two to agree.
	t.Run("status filter is applied only on the raw tier", func(t *testing.T) {
		got := gqlQuery(t, e, "workersDelay", `{ workersDelay(`+short+`, jobName:["jobA"]) {
			points { maxRunLength } } }`)
		// 999 is the seeded 'Failed' value; it must not appear.
		if v := got.Points[0]["maxRunLength"]; v == float64(999) {
			t.Error("raw tier returned a non-Deployed row: the status filter was not applied")
		}
	})

	t.Run("bucket timestamps are UTC and aligned", func(t *testing.T) {
		got := gqlQuery(t, e, "workersDelay", `{ workersDelay(`+short+`, jobName:["jobA"]) {
			intervalMinutes points { time } } }`)
		first, _ := got.Points[0]["time"].(string)
		ts, err := time.Parse(time.RFC3339, first)
		if err != nil {
			t.Fatalf("time %q is not RFC3339: %v", first, err)
		}
		if ts.Location() != time.UTC && ts.UTC() != ts {
			t.Errorf("time %q is not UTC", first)
		}
		want := time.Date(2025, 7, 1, 0, 0, 0, 0, time.UTC)
		if ts.Before(want) || ts.After(want.Add(6*time.Hour)) {
			t.Errorf("time %q falls outside the queried range — a timezone shift", first)
		}
	})

	t.Run("count merges on the rollup and counts on raw", func(t *testing.T) {
		mv := gqlQuery(t, e, "apiErrors", `{ apiErrors(`+long+`) { tier table points { time countErrors } } }`)
		if mv.Tier == "raw" {
			t.Fatalf("expected a rollup tier, got %q", mv.Tier)
		}
		if v := mv.Points[0]["countErrors"]; v == nil {
			t.Error("countErrors was null on the rollup tier")
		}

		raw := gqlQuery(t, e, "apiErrors", `{ apiErrors(`+short+`) { tier points { time countErrors } } }`)
		if raw.Tier != "raw" {
			t.Fatalf("expected the raw tier, got %q", raw.Tier)
		}
		if v := raw.Points[0]["countErrors"]; v == nil {
			t.Error("countErrors was null on the raw tier")
		}
	})

	// error_hash is grouped by the MVs but left out of their ORDER BY, so the
	// rollup collapses distinct hashes. Selecting it must drop to raw.
	t.Run("errorHash forces the raw tier over a long range", func(t *testing.T) {
		got := gqlQuery(t, e, "apiErrors", `{ apiErrors(`+long+`) {
			tier table points { time errorHash countErrors } } }`)
		if got.Tier != "raw" {
			t.Errorf("tier: got %q want raw", got.Tier)
		}
		if got.Table != "api_errors" {
			t.Errorf("table: got %q want api_errors", got.Table)
		}
		if len(got.Points) == 0 {
			t.Fatal("no points returned")
		}
		if got.Points[0]["errorHash"] == nil {
			t.Error("errorHash was null")
		}
	})

	// Until `cron` was added to the fixture this case only ever exercised the
	// error path, so the generic query's column projection, LIMIT, and row
	// mapping had never actually run against ClickHouse.
	t.Run("generic table returns rows", func(t *testing.T) {
		body, _ := json.Marshal(map[string]string{"query": `{ table(name:"cron",
			from:"2025-07-01T00:00:00Z", to:"2025-07-02T00:00:00Z", limit:5) { table columns rows } }`})
		req := httptest.NewRequest(http.MethodPost, "/api/internal/graphql", strings.NewReader(string(body)))
		req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)

		var res gqlResult
		if err := json.Unmarshal(rec.Body.Bytes(), &res); err != nil {
			t.Fatalf("response was not valid JSON: %s", rec.Body.String())
		}
		if len(res.Errors) > 0 {
			t.Fatalf("graphql errors: %s", res.Errors[0].Message)
		}
		var out struct {
			Table   string           `json:"table"`
			Columns []string         `json:"columns"`
			Rows    []map[string]any `json:"rows"`
		}
		if err := json.Unmarshal(res.Data["table"], &out); err != nil {
			t.Fatalf("decode table: %v", err)
		}
		if out.Table != "cron" {
			t.Errorf("table: got %q want cron", out.Table)
		}
		// The allowlist plus the time column, which is always returned.
		want := []string{"source", "colo", "coloid", "machine", "timestamp"}
		if strings.Join(out.Columns, ",") != strings.Join(want, ",") {
			t.Errorf("columns: got %v want %v", out.Columns, want)
		}
		if len(out.Rows) != 5 {
			t.Fatalf("rows: got %d want 5 (the requested limit)", len(out.Rows))
		}
		for _, col := range want {
			if _, ok := out.Rows[0][col]; !ok {
				t.Errorf("row is missing column %q: %v", col, out.Rows[0])
			}
		}
		// median_latency-style AggregateFunction columns must never be
		// projected; cron has none, so assert the allowlist is exactly honoured.
		if len(out.Rows[0]) != len(want) {
			t.Errorf("row carries unexpected columns: %v", out.Rows[0])
		}
	})

	t.Run("generic table refuses a table not on the allowlist", func(t *testing.T) {
		body, _ := json.Marshal(map[string]string{"query": `{ table(name:"job_runs",
			from:"2025-07-01T00:00:00Z", to:"2025-07-02T00:00:00Z") { table } }`})
		req := httptest.NewRequest(http.MethodPost, "/api/internal/graphql", strings.NewReader(string(body)))
		req.Header.Set(echo.HeaderContentType, echo.MIMEApplicationJSON)
		rec := httptest.NewRecorder()
		e.ServeHTTP(rec, req)

		var res gqlResult
		if err := json.Unmarshal(rec.Body.Bytes(), &res); err != nil {
			t.Fatalf("response was not valid JSON: %s", rec.Body.String())
		}
		if len(res.Errors) == 0 {
			t.Error("a family table reached through the generic path would bypass the ladder")
		}
	})
}
