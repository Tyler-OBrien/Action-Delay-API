package rewrite

import (
	"strings"
	"testing"
)

// The queries below are the real statements Action-Delay-API's REST service
// issues, copied from Action-Delay-API-Core/Services/ClickHouseService.*.cs. They
// share two traits that used to make every one of them a parse error: plural
// INTERVAL units, and ClickHouse bound parameters whose values travel in param_*
// query arguments rather than in the SQL.
//
// A parse error skips the passthrough row guard, so these — the queries the
// rewriter understands least — were the only ones flowing to ClickHouse
// uncapped. They must classify as guarded passthrough instead.
var adpQueries = map[string]struct {
	sql    string
	family string
	table  string
}{
	"normal_job_analytics_raw": {
		sql:    `SELECT avg(run_length) as avg_run_length, toStartOfInterval(run_time, INTERVAL 5 MINUTES) as time_period FROM "default"."job_runs" WHERE run_time > {startDateTime:DateTime} and  run_time < {endDateTime:DateTime} and job_name in {jobs:Array(String)} and run_status = 'Deployed' Group by time_period ORDER BY time_period`,
		family: "workersDelay",
		table:  "job_runs",
	},
	"normal_job_analytics_agg": {
		sql:    `SELECT avgMerge(avg_run_length) as avg_run_length, toStartOfInterval(average_time, INTERVAL 720 MINUTES) as time_period FROM "default"."job_runs_mv_12_hours" WHERE average_time > {startDateTime:DateTime} and  average_time < {endDateTime:DateTime} and job_name in {jobs:Array(String)} Group by time_period ORDER BY time_period`,
		family: "workersDelay",
		table:  "job_runs_mv_12_hours",
	},
	"job_error_analytics": {
		sql:    `SELECT job_name, error_hash, toStartOfInterval(run_time, INTERVAL 5 MINUTES) as time_period, count() AS "failures" FROM "default"."job_runs" WHERE run_time > {startDateTime:DateTime} and  run_time < {endDateTime:DateTime} and job_name in {jobs:Array(String)} Group by time_period, job_name, error_hash ORDER BY time_period`,
		family: "workersDelay",
		table:  "job_runs",
	},
	"job_success_rate_countif": {
		sql:    `SELECT toStartOfInterval(run_time, INTERVAL 5 MINUTES) as time_period, countIf(run_status = {successStatus:String}) AS "success_count", count() AS "total_count" FROM "default"."job_runs" WHERE run_time > {startDateTime:DateTime} and run_time < {endDateTime:DateTime} and job_name in {jobs:Array(String)} Group by time_period ORDER BY time_period`,
		family: "workersDelay",
		table:  "job_runs",
	},
	"normal_job_location_analytics": {
		sql:    `SELECT avg(run_length) as avg_run_length, toStartOfInterval(run_time, INTERVAL 5 MINUTES) as time_period FROM "default"."job_runs_locations" WHERE run_time > {startDateTime:DateTime} and  run_time < {endDateTime:DateTime} and job_name in {jobs:Array(String)} and run_status = 'Deployed' and location_name in {locations:Array(String)}  Group by time_period  ORDER BY time_period`,
		family: "workersDelayLocations",
		table:  "job_runs_locations",
	},
	// Not in any configured family, but must still resolve its table name so the
	// log line attributes the guard to something.
	"colo_location_analytics": {
		sql:    `SELECT location_id, toStartOfInterval(time_bucket, INTERVAL 5 MINUTES) AS time_period, sum(run_count) AS run_count, quantileMerge(0.5)(median_latency) AS median_latency, sum(sum_latency) AS sum_latency FROM "default"."job_runs_locations_perf_colo_5m" WHERE time_bucket > {startDateTime:DateTime} AND time_bucket < {endDateTime:DateTime} AND job_name IN {jobs:Array(String)} AND location_name IN {locations:Array(String)} GROUP BY location_id, time_period ORDER BY time_period, location_id`,
		family: "",
		table:  "job_runs_locations_perf_colo_5m",
	},
	// A JOIN never resolves to a plain table, so family and table stay empty.
	"by_region_join": {
		sql:    `SELECT  count() AS event_count, c.FriendlyRegionName AS region, toStartOfInterval(run_time, INTERVAL 5 MINUTES) AS time_period FROM "default"."job_runs_locations" INNER JOIN colo_data_from_pg AS c ON location_id = toString(c.ColoId) WHERE run_time > {startDateTime:DateTime} AND run_time < {endDateTime:DateTime} AND job_name IN {jobs:Array(String)} AND location_name IN {locations:Array(String)} GROUP BY time_period, region ORDER BY time_period`,
		family: "",
		table:  "",
	},
}

func TestBoundParamQueriesAreGuardedPassthrough(t *testing.T) {
	r := New(testCfg(t))
	for name, tc := range adpQueries {
		t.Run(name, func(t *testing.T) {
			res := r.Rewrite(tc.sql)
			if res.Outcome != OutcomePassthrough {
				t.Errorf("outcome: got %q want %q (reason=%q)", res.Outcome, OutcomePassthrough, res.Reason)
			}
			if !res.Guard {
				t.Errorf("guard: got false, want true — an unrecognized query must be row-capped (reason=%q)", res.Reason)
			}
			if res.Family != tc.family {
				t.Errorf("family: got %q want %q", res.Family, tc.family)
			}
			if res.Table != tc.table {
				t.Errorf("table: got %q want %q", res.Table, tc.table)
			}
		})
	}
}

// TestSubstitutedQueriesAreNeverRewritten pins the safety invariant: the parsed
// statement contains dummy literals standing in for values the client bound out
// of band, so it must never reach ClickHouse. Forwarding it would silently
// replace the caller's real time range and job list.
func TestSubstitutedQueriesAreNeverRewritten(t *testing.T) {
	r := New(testCfg(t))
	for name, tc := range adpQueries {
		t.Run(name, func(t *testing.T) {
			res := r.Rewrite(tc.sql)
			if res.Changed {
				t.Errorf("Changed=true for a bound-parameter query; SQL=%q", res.SQL)
			}
			if res.SQL != "" {
				t.Errorf("produced SQL for a bound-parameter query: %q", res.SQL)
			}
		})
	}

	// The dummy values must not leak even when every other precondition for a
	// rewrite is satisfied: a long span, a known family, a mappable aggregate.
	q := `SELECT toStartOfInterval(run_time, INTERVAL 1 MINUTE) AS t, avg(run_length) AS d FROM "default"."job_runs" WHERE run_status = 'Deployed' AND run_time >= toDateTime(1749000000) AND run_time <= toDateTime(1751592000) AND job_name IN {jobs:Array(String)} GROUP BY t ORDER BY t`
	res := r.Rewrite(q)
	if res.Changed {
		t.Errorf("Changed=true despite a bound parameter; SQL=%q", res.SQL)
	}
	if !res.Guard {
		t.Error("guard: got false, want true")
	}
	// The time range here was perfectly readable; the parameter that blocked the
	// rewrite was the IN list. The reason must not blame the time range.
	if want := "query binds parameters the proxy cannot substitute"; res.Reason != want {
		t.Errorf("reason: got %q want %q", res.Reason, want)
	}
	if res.Family != "workersDelay" || res.Table != "job_runs" {
		t.Errorf("classification lost: family=%q table=%q", res.Family, res.Table)
	}
}

// Plural INTERVAL units alone are a pure notation difference — ClickHouse treats
// INTERVAL 1 MINUTES and INTERVAL 1 MINUTE identically — so normalizing them must
// not cost a rewrite.
func TestPluralIntervalStillRewrites(t *testing.T) {
	r := New(testCfg(t))
	const q = `SELECT toStartOfInterval(run_time, INTERVAL 1 MINUTES) AS t, avg(run_length) AS d FROM "default"."job_runs" WHERE run_status = 'Deployed' AND run_time >= toDateTime(1749000000) AND run_time <= toDateTime(1751592000) GROUP BY t ORDER BY t`
	res := r.Rewrite(q)
	if res.Outcome != OutcomeRewritten || !res.Changed {
		t.Fatalf("outcome=%q changed=%v reason=%q; want a rewrite", res.Outcome, res.Changed, res.Reason)
	}
	if strings.Contains(res.SQL, "MINUTES") {
		t.Errorf("emitted SQL kept a plural unit: %s", res.SQL)
	}
}

func TestNormalizeForParse(t *testing.T) {
	cases := []struct {
		name       string
		in, want   string
		wantUnsafe bool
	}{
		{"untouched", `SELECT 1 FROM job_runs`, `SELECT 1 FROM job_runs`, false},
		{"plural only is safe", `INTERVAL 5 MINUTES`, `INTERVAL 5 MINUTE`, false},
		{"singular untouched", `INTERVAL '3' HOUR`, `INTERVAL '3' HOUR`, false},
		{"plural quoted operand", `INTERVAL '3' HOURS`, `INTERVAL '3' HOUR`, false},
		{"plural identifier operand", `INTERVAL n DAYS`, `INTERVAL n DAY`, false},
		{"datetime param", `t > {from:DateTime}`, `t > toDateTime(0)`, true},
		{"array param", `x IN {jobs:Array(String)}`, `x IN []`, true},
		{"string param", `s = {name:String}`, `s = ''`, true},
		{"numeric param", `n = {lim:UInt32}`, `n = 0`, true},
		{"both normalizations", `INTERVAL 5 MINUTES AND t > {from:DateTime}`, `INTERVAL 5 MINUTE AND t > toDateTime(0)`, true},
		// A column literally named MINUTES must not be truncated.
		{"unrelated identifier", `SELECT MINUTES FROM t`, `SELECT MINUTES FROM t`, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got, unsafe := normalizeForParse(tc.in)
			if got != tc.want {
				t.Errorf("got  %q\nwant %q", got, tc.want)
			}
			if unsafe != tc.wantUnsafe {
				t.Errorf("unsafe: got %v want %v", unsafe, tc.wantUnsafe)
			}
		})
	}
}
