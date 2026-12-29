package gql

import (
	"strings"
	"testing"
)

// The /routing baseline: a week reads the 12-hour rollup and a few hours the
// 30-minute one. Neither may fall back to the raw rows, which is what made it slow.
func TestRoutingCountsUseRollups(t *testing.T) {
	for _, span := range []struct{ from, to, table string }{
		{"2026-12-01T12:00:00Z", "2026-12-08T11:59:00Z", "job_runs_locations_perf_regions_mv_12_hours"},
		{"2026-12-01T12:30:00Z", "2026-12-01T15:29:00Z", "job_runs_locations_perf_regions_mv_30_mins"},
	} {
		t.Run(span.table, func(t *testing.T) {
			schema, executor := newSchema(t)
			mustRun(t, schema, `{ routingCounts(from:"`+span.from+`",to:"`+span.to+`",maxPoints:1,jobName:["a","b"]) {points {jobName locationName locationId countRequests}}}`)
			sql := executor.last()
			for _, want := range []string{span.table, "countMerge(event_count)", "location_id", "job_name IN ('a', 'b')"} {
				if !strings.Contains(sql, want) {
					t.Fatalf("missing %s: %s", want, sql)
				}
			}
			if strings.Contains(sql, "run_status") {
				t.Fatalf("the rollups have no run_status column: %s", sql)
			}
		})
	}
}
