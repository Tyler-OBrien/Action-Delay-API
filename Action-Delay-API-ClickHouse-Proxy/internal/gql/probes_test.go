package gql

import (
	"strings"
	"testing"
)

// The *Runs / *Probes families expose failed and cancelled rows plus columns
// the rollups never stored (outcome, failure_reason, colo_id, location_id,
// binding latency). They must read the raw table, never filter to successful
// runs, and group by whatever dimension was asked for.
func TestGraphQLOnlyOutcomeFamilies(t *testing.T) {
	cases := []struct {
		name  string
		query string
		want  []string
	}{
		{
			name:  "probe outcomes per location",
			query: `{ workersDelayProbes(from:"2026-10-10T00:00:00Z", to:"2026-10-17T00:00:00Z", jobName:["worker"]) { tier points { time locationName outcome failureReason count } } }`,
			want:  []string{"FROM `job_runs_locations`", "outcome", "failure_reason", "count()"},
		},
		{
			name:  "probe colo per location",
			query: `{ workersDelayProbes(from:"2026-10-16T00:00:00Z", to:"2026-10-17T00:00:00Z") { points { time locationName coloId count } } }`,
			want:  []string{"FROM `job_runs_locations`", "colo_id"},
		},
		{
			name:  "job-level outcome",
			query: `{ workersDelayRuns(from:"2026-10-10T00:00:00Z", to:"2026-10-17T00:00:00Z") { points { time jobName outcome runStatus count } } }`,
			want:  []string{"FROM `job_runs`", "outcome", "run_status"},
		},
		{
			name:  "perf binding vs total",
			query: `{ perfRuns(from:"2026-10-16T00:00:00Z", to:"2026-10-17T00:00:00Z") { points { time jobName medianAverageResponseLatency medianAverageBindingResponseLatency } } }`,
			want:  []string{"FROM `job_runs_perf`", "median(average_binding_response_latency)"},
		},
		{
			name:  "perf provider pop",
			query: `{ perfProbes(from:"2026-10-16T00:00:00Z", to:"2026-10-17T00:00:00Z") { points { time locationName locationId medianBindingResponseLatency } } }`,
			want:  []string{"FROM `job_runs_locations_perf`", "location_id", "median(binding_response_latency)"},
		},
		{
			name:  "ai probes",
			query: `{ aiProbes(from:"2026-10-16T00:00:00Z", to:"2026-10-17T00:00:00Z") { points { time locationName coloId outcome medianBindingResponseLatency } } }`,
			want:  []string{"FROM `job_runs_locations_ai`", "colo_id", "outcome"},
		},
		{
			name:  "ai job-level binding",
			query: `{ aiRuns(from:"2026-10-16T00:00:00Z", to:"2026-10-17T00:00:00Z") { points { time jobName medianAverageBindingResponseLatency count } } }`,
			want:  []string{"FROM `job_runs_ai`", "median(average_binding_response_latency)"},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			s, fe := newSchema(t)
			mustRun(t, s, tc.query)
			sql := fe.last()
			for _, w := range tc.want {
				if !strings.Contains(sql, w) {
					t.Errorf("SQL missing %q:\n%s", w, sql)
				}
			}
			if strings.Contains(sql, "run_status = ") {
				t.Errorf("SQL filters run_status, hiding failures:\n%s", sql)
			}
		})
	}
}
