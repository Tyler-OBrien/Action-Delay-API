package gql

import (
	"strings"
	"testing"
)

func TestPerformanceErrorLocationsUseRollups(t *testing.T) {
	for _, span := range []struct{ to, table string }{{"2026-09-08T00:00:00Z", "api_errors_perf_mv_30_mins"}, {"2026-10-01T00:00:00Z", "api_errors_perf_mv_12_hours"}} {
		t.Run(span.table, func(t *testing.T) {
			schema, executor := newSchema(t)
			mustRun(t, schema, `{ apiErrorsPerf(from:"2026-09-01T00:00:00Z",to:"`+span.to+`",maxPoints:14,jobName:["test"],locationName:["iad"]) {tier intervalMinutes points {time locationName countErrors}}}`)
			sql := executor.last()
			for _, want := range []string{span.table, "countMerge(error_count)", "location_name", "'iad'"} {
				if !strings.Contains(sql, want) {
					t.Fatalf("missing %s: %s", want, sql)
				}
			}
			if strings.Contains(sql, "error_hash") {
				t.Fatalf("error hash must not enter location rollup query: %s", sql)
			}
		})
	}
}
