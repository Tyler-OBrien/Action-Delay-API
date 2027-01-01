package rewrite

import (
	"flag"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"adp-proxy/internal/config"
)

var update = flag.Bool("update", false, "regenerate golden .out.sql files")

func testCfg(t *testing.T) *config.Config {
	t.Helper()
	c, err := config.Load("../../config.yaml")
	if err != nil {
		t.Fatalf("load config: %v", err)
	}
	return c
}

// withErrorTables gives the errors prepared tables, which ours no longer have.
func withErrorTables(c *config.Config) *config.Config {
	for i := range c.Families {
		if c.Families[i].Name == "apiErrors" {
			c.Families[i].Tiers = map[string]config.Tier{
				"m30": {Table: "api_errors_mv_30_mins", TimeCol: "average_time", GranularityMin: 30},
				"h12": {Table: "api_errors_mv_12_hours", TimeCol: "average_time", GranularityMin: 720},
			}
		}
	}
	return c
}

// want describes the expected decision for one fixture. SQL is asserted via the
// paired .out.sql golden file (only when changed is true).
type want struct {
	outcome  string
	family   string
	tier     string
	interval int
	changed  bool
}

func TestRewriteGolden(t *testing.T) {
	r := New(testCfg(t))

	cases := map[string]want{
		"mv_swap_90d":             {OutcomeRewritten, "workersDelay", "m30", 360, true},
		"paren_where":             {OutcomeRewritten, "workersDelay", "m30", 360, true},
		"raw_stays_3h":            {OutcomePassthrough, "workersDelay", "raw", 1, false},
		"half_hours_10d":          {OutcomeRewritten, "workersDelay", "m30", 30, true},
		"ineligible_non_deployed": {OutcomeRewritten, "workersDelay", "raw", 360, true},
		"mv_to_raw_short":         {OutcomeRewritten, "workersDelay", "raw", 1, true},
		"api_errors_count_90d":    {OutcomeRewritten, "apiErrors", "m30", 360, true},
		"ms_time_form":            {OutcomeRewritten, "workersDelay", "m30", 360, true},
		"between_bounds":          {OutcomeRewritten, "workersDelay", "m30", 360, true},
		"hint_force_raw":          {OutcomeRewritten, "workersDelay", "raw", 360, true},
		"fixed_bucket_hour":       {OutcomeRewritten, "workersDelay", "m30", 360, true},
		"pt_non_family":           {OutcomePassthrough, "", "", 0, false},
		"pt_union":                {OutcomePassthrough, "", "", 0, false},
		"pt_no_bucket":            {OutcomePassthrough, "workersDelay", "", 0, false},
		"pt_seconds":              {OutcomePassthrough, "workersDelay", "", 0, false},
		"pt_month":                {OutcomePassthrough, "workersDelay", "", 0, false},
		"yabs_geekbenchsingle":    {OutcomeRewritten, "yabs", "raw", 260, true},
		"yabs_speedrw":            {OutcomeRewritten, "yabs", "raw", 260, true},
		"ws_count":                {OutcomeRewritten, "websocketMonitoring", "raw", 260, true},
	}

	for name, w := range cases {
		t.Run(name, func(t *testing.T) {
			in := readFixture(t, name+".in.sql")
			res := r.Rewrite(in)

			if res.Outcome != w.outcome {
				t.Errorf("outcome: got %q want %q (reason=%q)", res.Outcome, w.outcome, res.Reason)
			}
			if res.Family != w.family {
				t.Errorf("family: got %q want %q", res.Family, w.family)
			}
			if res.Changed != w.changed {
				t.Errorf("changed: got %v want %v (reason=%q)", res.Changed, w.changed, res.Reason)
			}
			if w.changed {
				if res.Tier != w.tier {
					t.Errorf("tier: got %q want %q", res.Tier, w.tier)
				}
				if res.IntervalMin != w.interval {
					t.Errorf("interval: got %d want %d", res.IntervalMin, w.interval)
				}
			} else {
				// Pass-through must be byte-identical: the rewriter yields no SQL
				// and the proxy forwards the original body untouched.
				if res.SQL != "" {
					t.Errorf("passthrough must not produce SQL, got %q", res.SQL)
				}
			}

			goldenPath := filepath.Join("testdata", "queries", name+".out.sql")
			if w.changed {
				if *update {
					writeGolden(t, goldenPath, res.SQL)
					return
				}
				wantSQL := strings.TrimRight(readFile(t, goldenPath), "\n")
				if res.SQL != wantSQL {
					t.Errorf("SQL mismatch:\n got: %s\nwant: %s", res.SQL, wantSQL)
				}
			}
		})
	}
}

// TestRewriteNeverPanics feeds malformed and exotic input; the rewriter must
// always return a Result and never panic (recover() is the last line of defense).
func TestRewriteNeverPanics(t *testing.T) {
	r := New(testCfg(t))
	inputs := []string{
		"",
		"not sql at all ;;;",
		"SELECT",
		"SELECT * FROM",
		"SELECT 1",
		"DROP TABLE job_runs",
		"SELECT toStartOfInterval(run_time) FROM job_runs",
		"/* adp:tier= */ SELECT avg(run_length) FROM job_runs",
		"SELECT avg(run_length) FROM job_runs WHERE run_time >= toDateTime() GROUP BY t",
		strings.Repeat("SELECT (", 200),
	}
	for _, in := range inputs {
		res := r.Rewrite(in)
		if res.Outcome == OutcomeRewritten && res.SQL == "" {
			t.Errorf("rewritten outcome with empty SQL for %q", in)
		}
	}
}

func readFixture(t *testing.T, name string) string {
	t.Helper()
	return strings.TrimRight(readFile(t, filepath.Join("testdata", "queries", name)), "\n")
}

func readFile(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read %s: %v", path, err)
	}
	return string(b)
}

func writeGolden(t *testing.T, path, sql string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(sql+"\n"), 0o644); err != nil {
		t.Fatalf("write golden %s: %v", path, err)
	}
}
