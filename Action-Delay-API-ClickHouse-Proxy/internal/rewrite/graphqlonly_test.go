package rewrite

import "testing"

// GraphQL-only families read tables a routed family owns; they must not take
// over how those tables' passthrough queries rewrite.
func TestGraphQLOnlyFamiliesDoNotRouteTables(t *testing.T) {
	r := New(testCfg(t))
	for table, owner := range map[string]string{
		"job_runs":                "workersDelay",
		"job_runs_locations":      "workersDelayLocations",
		"job_runs_ai":             "ai",
		"job_runs_locations_ai":   "aiLocations",
		"job_runs_perf":           "perf",
		"job_runs_locations_perf": "perfLocations",
	} {
		if got := r.tableTo[table].family; got == nil || got.Name != owner {
			name := "<none>"
			if got != nil {
				name = got.Name
			}
			t.Errorf("%s routes to %s, want %s", table, name, owner)
		}
	}
}
