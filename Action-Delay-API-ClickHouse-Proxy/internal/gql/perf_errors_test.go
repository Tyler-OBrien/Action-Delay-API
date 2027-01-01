package gql

import (
	"strings"
	"testing"

	"adp-proxy/internal/config"
)

// The website's errors by location need the widths and names of the prepared tiers.
func TestPerformanceErrorsByLocationCountTheSingleErrors(t *testing.T) {
	for _, span := range []struct {
		to, tier string
		minutes  int
	}{{"2026-09-08T00:00:00Z", "m30", 720}, {"2026-10-01T00:00:00Z", "h12", 4320}} {
		t.Run(span.tier, func(t *testing.T) {
			schema, executor := newSchema(t)
			res := mustRun(t, schema, `{ apiErrorsPerf(from:"2026-09-01T00:00:00Z",to:"`+span.to+`",maxPoints:14,jobName:["test"],locationName:["iad"]) {tier intervalMinutes points {time locationName countErrors}}}`)
			if tier, minutes := firstField(res, "tier"), firstField(res, "intervalMinutes"); tier != span.tier || minutes != span.minutes {
				t.Errorf("got %v with %v minutes, want %s with %d", tier, minutes, span.tier, span.minutes)
			}
			sql := executor.last()
			for _, want := range []string{"FROM `api_errors_perf`", "count()", "location_name", "'iad'"} {
				if !strings.Contains(sql, want) {
					t.Errorf("missing %s: %s", want, sql)
				}
			}
			if strings.Contains(sql, "error_hash") || strings.Contains(sql, "Merge(") {
				t.Errorf("neither the kind of error nor a prepared state belongs here: %s", sql)
			}
		})
	}
}

func TestPreparedCountsAreMerged(t *testing.T) {
	fam := &config.Family{Metrics: map[string]config.Metric{"errors": {Count: "error_count"}}}
	if got, err := aggExpr(fam, aggRef{metric: "errors", op: "count"}, true); err != nil || got != "countMerge(error_count)" {
		t.Errorf("got %q, %v", got, err)
	}
}
