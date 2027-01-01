package gql

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"sync/atomic"
	"testing"

	"adp-proxy/internal/config"

	"github.com/graphql-go/graphql"
)

// fakeExec captures the generated SQL instead of running it, so these tests
// assert on exactly what would reach ClickHouse.
type fakeExec struct {
	sql     []string
	maxRows int
	body    string
	err     error
}

func (f *fakeExec) Query(_ context.Context, q Question) ([]byte, error) {
	f.sql = append(f.sql, q.SQL)
	f.maxRows = q.MaxRows
	if f.err != nil {
		return nil, f.err
	}
	if f.body == "" {
		return q.Read(strings.NewReader(`{"data":[]}`))
	}
	return q.Read(strings.NewReader(f.body))
}

func (f *fakeExec) last() string {
	if len(f.sql) == 0 {
		return ""
	}
	return f.sql[len(f.sql)-1]
}

func testCfg(t *testing.T) *config.Config {
	t.Helper()
	c, err := config.Load("../../config.yaml")
	if err != nil {
		t.Fatalf("load config: %v", err)
	}
	return c
}

func newSchema(t *testing.T) (*Schema, *fakeExec) {
	t.Helper()
	cfg := testCfg(t)
	fe := &fakeExec{}
	s, err := Build(cfg, NewResolver(cfg, fe))
	if err != nil {
		t.Fatalf("build schema: %v", err)
	}
	return s, fe
}

func run(t *testing.T, s *Schema, q string) *graphql.Result {
	t.Helper()
	use := &usage{visitor: t.Context(), rowsLeft: 1 << 30, held: new(atomic.Int64), maxHeld: 1 << 40}
	return graphql.Do(graphql.Params{Schema: s.Schema, RequestString: q, Context: context.WithValue(t.Context(), usageKey{}, use)})
}

// mustRun fails on any GraphQL error, for cases that should resolve cleanly.
func mustRun(t *testing.T, s *Schema, q string) *graphql.Result {
	t.Helper()
	res := run(t, s, q)
	if len(res.Errors) > 0 {
		t.Fatalf("unexpected errors: %v", res.Errors)
	}
	return res
}

// TestSchemaCoversEveryFamily pins that the schema really is generated from
// config rather than hand-maintained: every family becomes a query field.
func TestSchemaCoversEveryFamily(t *testing.T) {
	cfg := testCfg(t)
	s, _ := newSchema(t)
	fields := s.Schema.QueryType().Fields()

	for _, fam := range cfg.Families {
		name := lowerFirst(fam.Name)
		f, ok := fields[name]
		if !ok {
			t.Errorf("family %q has no query field %q", fam.Name, name)
			continue
		}
		// Every configured dimension must be both a filter argument and a
		// selectable point field.
		argNames := map[string]bool{}
		for _, a := range f.Args {
			argNames[a.PrivateName] = true
		}
		for _, dim := range fam.Dimensions {
			want := lowerFirst(snakeToCamel(dim))
			if !argNames[want] {
				t.Errorf("family %q: dimension %q has no filter argument %q", fam.Name, dim, want)
			}
		}
		for _, req := range []string{"from", "to", "maxPoints"} {
			if !argNames[req] {
				t.Errorf("family %q: missing %q argument", fam.Name, req)
			}
		}
	}

	if _, ok := fields["table"]; !ok {
		t.Error("generic `table` field is missing")
	}
}

// TestOnlyConfiguredOpsBecomeFields guards the property that makes generation
// safe: a family cannot expose an aggregate whose column it does not declare.
// perfLocations is the case that matters — it has no run_length metric.
func TestOnlyConfiguredOpsBecomeFields(t *testing.T) {
	s, _ := newSchema(t)
	res := mustRun(t, s, `{ __type(name:"PerfLocationsPoint") { fields { name } } }`)

	got := map[string]bool{}
	typ := res.Data.(map[string]any)["__type"].(map[string]any)
	for _, f := range typ["fields"].([]any) {
		got[f.(map[string]any)["name"].(string)] = true
	}
	for _, absent := range []string{"avgRunLength", "minRunLength", "medianRunLength", "p90RunLength"} {
		if got[absent] {
			t.Errorf("PerfLocationsPoint exposes %q, but job_runs_locations_perf has no run_length column", absent)
		}
	}
	for _, present := range []string{"avgResponseLatency", "medianResponseLatency", "p90ResponseLatency", "p99ResponseLatency", "time", "jobName"} {
		if !got[present] {
			t.Errorf("PerfLocationsPoint is missing %q", present)
		}
	}
}

func TestGeneratedSQL(t *testing.T) {
	cases := []struct {
		name     string
		query    string
		wantTier string
		want     []string // substrings that must appear
		absent   []string
	}{
		{
			name:     "raw tier keeps the status filter and groups by dimension",
			query:    `{ workersDelay(from:"2025-07-01T00:00:00Z", to:"2025-07-01T03:00:00Z") { tier points { time jobName avgRunLength } } }`,
			wantTier: "raw",
			want: []string{
				"FROM `job_runs`",
				"toStartOfInterval(run_time, INTERVAL 1 MINUTE) AS t",
				"avg(run_length)",
				"run_status = 'Deployed'",
				"GROUP BY t, job_name",
			},
		},
		{
			// The status filter is baked into the MV definition, so repeating it
			// would reference a column the rollup does not carry.
			name:     "mv tier merges states and drops the status filter",
			query:    `{ workersDelay(from:"2025-04-01T00:00:00Z", to:"2025-06-30T00:00:00Z") { tier points { time avgRunLength medianRunLength } } }`,
			wantTier: "m30",
			want: []string{
				"FROM `job_runs_30m`",
				"avgMerge(avg_run_length)",
				"quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_run_length)[1]",
				"average_time >=",
			},
			absent: []string{"run_status"},
		},
		{
			// A tier-less family has nowhere to escalate to, so it stays on the
			// raw table and only widens the bucket.
			name:     "raw-only family widens instead of switching tier",
			query:    `{ websocketMonitoring(from:"2025-06-01T00:00:00Z", to:"2025-07-01T00:00:00Z") { tier points { time source medianDuration } } }`,
			wantTier: "raw",
			want:     []string{"FROM `websocket_monitoring`", "median(duration)", "toStartOfInterval(timestamp, INTERVAL 87 MINUTE)", "(closedby = '' OR pongsrecv > 0)"},
		},
		{
			// p90/p99 read further indexes of the same quantilesState the
			// median reads index 1 of; the index must match the MV's levels.
			name:     "mv tier reads tail quantiles by level index",
			query:    `{ workersDelay(from:"2025-04-01T00:00:00Z", to:"2025-06-30T00:00:00Z") { tier points { time p90RunLength p99RunLength } } }`,
			wantTier: "m30",
			want: []string{
				"quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_run_length)[2] AS `p90RunLength`",
				"quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_run_length)[3] AS `p99RunLength`",
			},
		},
		{
			name:     "raw tier computes tail quantiles directly",
			query:    `{ ai(from:"2025-07-01T00:00:00Z", to:"2025-07-01T03:00:00Z") { tier points { time p90AverageResponseLatency p99AverageResponseLatency } } }`,
			wantTier: "raw",
			want: []string{
				"quantile(0.9)(average_response_latency) AS `p90AverageResponseLatency`",
				"quantile(0.99)(average_response_latency) AS `p99AverageResponseLatency`",
			},
			absent: []string{"p90(", "p99("},
		},
		{
			name:     "dimension filters become IN lists",
			query:    `{ workersDelayLocations(from:"2025-07-01T00:00:00Z", to:"2025-07-01T03:00:00Z", jobName:["worker","dns"], locationName:["EWR"]) { tier points { time avgRunLength } } }`,
			wantTier: "raw",
			want:     []string{"job_name IN ('worker', 'dns')", "location_name IN ('EWR')"},
		},
		{
			name:     "errors are counted one by one, at the widths of the ladder",
			query:    `{ apiErrors(from:"2025-04-01T00:00:00Z", to:"2025-06-30T00:00:00Z") { tier points { time countErrors } } }`,
			wantTier: "m30",
			want:     []string{"count()", "FROM `api_errors`", "INTERVAL 360 MINUTE"},
			absent:   []string{"Merge("},
		},
		{
			// Only the selected fields should reach the SELECT list.
			name:   "unselected metrics are not queried",
			query:  `{ workersDelay(from:"2025-07-01T00:00:00Z", to:"2025-07-01T03:00:00Z") { points { time avgRunLength } } }`,
			want:   []string{"avg(run_length)"},
			absent: []string{"response_latency", "min(", "max("},
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s, fe := newSchema(t)
			res := mustRun(t, s, tc.query)
			sql := fe.last()
			if sql == "" {
				t.Fatal("no SQL was generated")
			}
			for _, want := range tc.want {
				if !strings.Contains(sql, want) {
					t.Errorf("SQL missing %q\n  got: %s", want, sql)
				}
			}
			for _, absent := range tc.absent {
				if strings.Contains(sql, absent) {
					t.Errorf("SQL unexpectedly contains %q\n  got: %s", absent, sql)
				}
			}
			if tc.wantTier != "" {
				got := firstField(res, "tier")
				if got != tc.wantTier {
					t.Errorf("tier: got %v want %q", got, tc.wantTier)
				}
			}
		})
	}
}

// TestSamplingIsAlwaysBounded is the property the whole package exists for:
// whatever range is asked for, the bucket count stays within maxPoints.
func TestSamplingIsAlwaysBounded(t *testing.T) {
	cfg := testCfg(t)
	s, fe := newSchema(t)
	spans := []struct {
		name     string
		from, to string
	}{
		{"1 hour", "2025-07-01T00:00:00Z", "2025-07-01T01:00:00Z"},
		{"1 day", "2025-07-01T00:00:00Z", "2025-07-02T00:00:00Z"},
		{"30 days", "2025-06-01T00:00:00Z", "2025-07-01T00:00:00Z"},
		{"1 year", "2024-07-01T00:00:00Z", "2025-07-01T00:00:00Z"},
	}
	for _, sp := range spans {
		t.Run(sp.name, func(t *testing.T) {
			q := fmt.Sprintf(`{ workersDelay(from:%q, to:%q) { intervalMinutes points { time avgRunLength } } }`, sp.from, sp.to)
			res := mustRun(t, s, q)
			interval, ok := firstField(res, "intervalMinutes").(int)
			if !ok || interval <= 0 {
				t.Fatalf("intervalMinutes: got %v", firstField(res, "intervalMinutes"))
			}
			spanMin := spanMinutes(t, sp.from, sp.to)
			if points := spanMin / interval; points > cfg.MaxPoints {
				t.Errorf("%d buckets of %dmin exceeds maxPoints %d", points, interval, cfg.MaxPoints)
			}
			_ = fe
		})
	}
}

func TestMaxPointsIsClampedNotRejected(t *testing.T) {
	cfg := testCfg(t)
	s, _ := newSchema(t)
	// Far above the ceiling: the caller should still get data, at the ceiling's
	// resolution, rather than an error.
	q := `{ workersDelay(from:"2025-06-01T00:00:00Z", to:"2025-07-01T00:00:00Z", maxPoints:10000000) { intervalMinutes points { time avgRunLength } } }`
	res := mustRun(t, s, q)
	interval := firstField(res, "intervalMinutes").(int)
	spanMin := spanMinutes(t, "2025-06-01T00:00:00Z", "2025-07-01T00:00:00Z")
	if points := spanMin / interval; points > cfg.GraphQL.MaxPoints {
		t.Errorf("%d buckets exceeds the ceiling %d", points, cfg.GraphQL.MaxPoints)
	}
}

func TestRangeValidation(t *testing.T) {
	s, _ := newSchema(t)
	cases := map[string]string{
		"to before from": `{ workersDelay(from:"2025-07-01T00:00:00Z", to:"2025-06-01T00:00:00Z") { points { time avgRunLength } } }`,
		"span too wide":  `{ workersDelay(from:"2000-01-01T00:00:00Z", to:"2025-07-01T00:00:00Z") { points { time avgRunLength } } }`,
		"invalid from":   `{ workersDelay(from:"2025-13-99", to:"2025-07-01T01:00:00Z") { points { time avgRunLength } } }`,
		"partial date":   `{ workersDelay(from:"2025-07-01", to:"2025-07-02") { points { time avgRunLength } } }`,
	}
	for name, q := range cases {
		t.Run(name, func(t *testing.T) {
			res := run(t, s, q)
			if len(res.Errors) == 0 {
				t.Error("expected an error, got none")
			}
		})
	}
}

func TestGenericTable(t *testing.T) {
	s, fe := newSchema(t)

	t.Run("allowlisted table is bounded and limited", func(t *testing.T) {
		mustRun(t, s, `{ table(name:"cron", from:"2025-07-01T00:00:00Z", to:"2025-07-02T00:00:00Z", limit:50) { table columns } }`)
		sql := fe.last()
		for _, want := range []string{"FROM `cron`", "LIMIT 50", "`timestamp` >= toDateTime("} {
			if !strings.Contains(sql, want) {
				t.Errorf("SQL missing %q\n  got: %s", want, sql)
			}
		}
	})

	t.Run("limit is clamped to the table maximum", func(t *testing.T) {
		mustRun(t, s, `{ table(name:"cron", from:"2025-07-01T00:00:00Z", to:"2025-07-02T00:00:00Z", limit:999999) { table } }`)
		if !strings.Contains(fe.last(), "LIMIT 5000") {
			t.Errorf("limit was not clamped: %s", fe.last())
		}
	})

	t.Run("unknown table is refused", func(t *testing.T) {
		res := run(t, s, `{ table(name:"system.tables", from:"2025-07-01T00:00:00Z", to:"2025-07-02T00:00:00Z") { table } }`)
		if len(res.Errors) == 0 {
			t.Fatal("expected an error for a non-allowlisted table")
		}
	})

	t.Run("opaque aggregate columns are not exposed", func(t *testing.T) {
		mustRun(t, s, `{ table(name:"job_runs_locations_perf_colo_5m", from:"2025-07-01T00:00:00Z", to:"2025-07-02T00:00:00Z") { columns } }`)
		// median_latency is AggregateFunction(quantile(0.5), UInt32) — it reads
		// as opaque bytes without a -Merge, so it must stay out of the config
		// allowlist and therefore out of the SQL.
		if strings.Contains(fe.last(), "median_latency") {
			t.Errorf("projected an AggregateFunction column: %s", fe.last())
		}
	})
}

// TestFilterValuesAreEscaped covers the one place caller input reaches the SQL
// text. The value is a literal, never an identifier, so quoting is sufficient —
// but it must actually happen.
func TestFilterValuesAreEscaped(t *testing.T) {
	s, fe := newSchema(t)
	mustRun(t, s, `{ workersDelay(from:"2025-07-01T00:00:00Z", to:"2025-07-01T01:00:00Z", jobName:["a' OR 1=1 --"]) { points { time avgRunLength } } }`)
	sql := fe.last()
	if strings.Contains(sql, "OR 1=1 --'") && !strings.Contains(sql, `\'`) {
		t.Errorf("filter value was not escaped: %s", sql)
	}
	if !strings.Contains(sql, `\'`) {
		t.Errorf("expected an escaped quote in: %s", sql)
	}
}

// The GraphQL row cap must come from graphql.maxRows, not from
// passthroughRowLimit — the latter is documented as safe to set to 0 for fully
// transparent proxying, which would leave this public endpoint unbounded.
func TestRowCapComesFromGraphQLConfig(t *testing.T) {
	cfg := testCfg(t)
	cfg.PassthroughRowLimit = 0 // the "transparent passthrough" setting
	cfg.GraphQL.MaxRows = 1234
	fe := &fakeExec{}
	s, err := Build(cfg, NewResolver(cfg, fe))
	if err != nil {
		t.Fatal(err)
	}
	mustRun(t, s, `{ workersDelay(from:"2025-07-01T00:00:00Z", to:"2025-07-01T01:00:00Z") { points { time avgRunLength } } }`)
	if fe.maxRows != 1234 {
		t.Errorf("maxRows: got %d want 1234 — the cap must not follow passthroughRowLimit", fe.maxRows)
	}
}

func TestPointsAreMappedFromClickHouse(t *testing.T) {
	cfg := testCfg(t)
	fe := &fakeExec{body: `{"data":[
      {"t":"2025-07-01 00:00:00","jobName":"worker","avgRunLength":12.5},
      {"t":"2025-07-01 00:01:00","jobName":"worker","avgRunLength":13.5}]}`}
	s, err := Build(cfg, NewResolver(cfg, fe))
	if err != nil {
		t.Fatal(err)
	}
	res := mustRun(t, s, `{ workersDelay(from:"2025-07-01T00:00:00Z", to:"2025-07-01T01:00:00Z") { points { time jobName avgRunLength } } }`)

	b, _ := json.Marshal(res.Data)
	got := string(b)
	for _, want := range []string{`"time":"2025-07-01T00:00:00Z"`, `"jobName":"worker"`, `"avgRunLength":12.5`} {
		if !strings.Contains(got, want) {
			t.Errorf("response missing %s\n  got: %s", want, got)
		}
	}
}

// ---- helpers ----

func firstField(res *graphql.Result, name string) any {
	data, ok := res.Data.(map[string]any)
	if !ok {
		return nil
	}
	for _, v := range data {
		if series, ok := v.(map[string]any); ok {
			if got, ok := series[name]; ok {
				return got
			}
		}
	}
	return nil
}

// pointsOf returns the points list of a named root field.
func pointsOf(res *graphql.Result, field string) []any {
	data, ok := res.Data.(map[string]any)
	if !ok {
		return nil
	}
	series, ok := data[field].(map[string]any)
	if !ok {
		return nil
	}
	pts, _ := series["points"].([]any)
	return pts
}

func spanMinutes(t *testing.T, from, to string) int {
	t.Helper()
	f, ok := parseTime(from).(interface{ Unix() int64 })
	if !ok {
		t.Fatalf("parse %q", from)
	}
	g, ok := parseTime(to).(interface{ Unix() int64 })
	if !ok {
		t.Fatalf("parse %q", to)
	}
	return int((g.Unix() - f.Unix()) / 60)
}

// TestCountFieldSemantics separates the two things "count" can mean. A family
// with a configured count state column exposes it per metric; a tier-less
// family exposes one bucket row count. Neither should produce several identical
// count fields, which is what a naive per-metric expansion gives.
func TestCountFieldSemantics(t *testing.T) {
	s, fe := newSchema(t)

	fields := func(typeName string) map[string]bool {
		res := mustRun(t, s, fmt.Sprintf(`{ __type(name:%q) { fields { name } } }`, typeName))
		got := map[string]bool{}
		for _, f := range res.Data.(map[string]any)["__type"].(map[string]any)["fields"].([]any) {
			got[f.(map[string]any)["name"].(string)] = true
		}
		return got
	}

	// websocket_monitoring has no count state column on either metric, so a
	// per-metric count would just be count() repeated.
	ws := fields("WebsocketMonitoringPoint")
	if !ws["count"] {
		t.Error("raw-only family is missing the bucket `count` field")
	}
	for _, dup := range []string{"countDuration", "countAvgping"} {
		if ws[dup] {
			t.Errorf("WebsocketMonitoringPoint exposes %q, a duplicate of `count`", dup)
		}
	}

	// api_errors declares errors.count = error_count, a real state column.
	ae := fields("ApiErrorsPoint")
	if !ae["countErrors"] {
		t.Error("ApiErrorsPoint is missing countErrors")
	}
	if ae["count"] {
		t.Error("a tiered family must not expose a bare `count`: on a rollup it would count buckets, not events")
	}

	mustRun(t, s, `{ websocketMonitoring(from:"2025-07-01T00:00:00Z", to:"2025-07-02T00:00:00Z") { points { time count } } }`)
	if !strings.Contains(fe.last(), "count() AS `count`") {
		t.Errorf("bucket count did not render as count(): %s", fe.last())
	}
}

// A selection that names no metric is still a valid question — "which buckets
// are there?" — and a selection with no points at all only wants the tier
// decision, which the resolver already knows without asking ClickHouse.
func TestSparseSelections(t *testing.T) {
	t.Run("time only still queries", func(t *testing.T) {
		s, fe := newSchema(t)
		mustRun(t, s, `{ workersDelay(from:"2025-07-01T00:00:00Z", to:"2025-07-01T03:00:00Z") { points { time } } }`)
		sql := fe.last()
		if !strings.Contains(sql, "toStartOfInterval") || !strings.Contains(sql, "GROUP BY t") {
			t.Errorf("expected a bucket-only query, got: %s", sql)
		}
	})

	t.Run("metadata only skips clickhouse", func(t *testing.T) {
		s, fe := newSchema(t)
		res := mustRun(t, s, `{ workersDelay(from:"2025-04-01T00:00:00Z", to:"2025-06-30T00:00:00Z") { tier table intervalMinutes } }`)
		if len(fe.sql) != 0 {
			t.Errorf("a metadata-only query hit ClickHouse: %s", fe.last())
		}
		if got := firstField(res, "tier"); got != "m30" {
			t.Errorf("tier: got %v want m30", got)
		}
	})
}

// TestTailQuantilesNeedTheirLevel pins that p90/p99 only appear where the
// rollup states were built with that level: indexing a quantilesMerge result
// past its levels would silently read the wrong quantile (or NaN).
func TestTailQuantilesNeedTheirLevel(t *testing.T) {
	cfg := testCfg(t)
	for i := range cfg.Families {
		if cfg.Families[i].Name == "workersDelay" {
			cfg.Families[i].QuantileLevels = []float64{0.5, 0.9}
		}
	}
	s, err := Build(cfg, NewResolver(cfg, &fakeExec{}))
	if err != nil {
		t.Fatalf("build schema: %v", err)
	}
	res := mustRun(t, s, `{ __type(name:"WorkersDelayPoint") { fields { name } } }`)
	got := map[string]bool{}
	for _, f := range res.Data.(map[string]any)["__type"].(map[string]any)["fields"].([]any) {
		got[f.(map[string]any)["name"].(string)] = true
	}
	if !got["p90RunLength"] {
		t.Error("p90RunLength missing although 0.9 is a configured level")
	}
	if got["p99RunLength"] {
		t.Error("p99RunLength exposed although 0.99 is not a configured level")
	}
}
