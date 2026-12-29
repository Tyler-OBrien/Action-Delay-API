package rewrite

import (
	"testing"

	"adp-proxy/internal/config"
)

func TestPickDataSet(t *testing.T) {
	l := testCfg(t).IntervalLadder
	const maxPoints = 500
	cases := []struct {
		name     string
		spanMin  float64
		wantTier string
		wantIvl  int
	}{
		{"1h", 60, "raw", 1},             // 60/1 = 60 pts
		{"3h", 180, "raw", 1},            // 180/1 = 180 pts
		{"6h", 360, "raw", 1},            // 360/1 = 360 pts
		{"12h", 720, "raw", 2},           // 720/1=720>500; 720/2=360 ok
		{"1d", 1440, "raw", 5},           // 1440/2=720>500; 1440/5=288 ok
		{"3d", 4320, "raw", 10},          // 4320/10=432 ok (4320/5=864>500)
		{"10d", 14400, "m30", 30},        // 14400/30=480 ok (14400/15=960>500)
		{"30d", 43200, "m30", 120},       // 43200/120=360 ok (43200/60=720>500)
		{"90d", 129600, "m30", 360},      // 129600/240=540>500; /360=360 ok
		{"1y", 525600, "h12", 1440},      // first h12 rung that fits: 525600/1440=365 ok
		{"huge", 99999999, "h12", 43200}, // nothing fits → coarsest rung
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := PickDataSet(l, c.spanMin, maxPoints)
			if got.TierID != c.wantTier || got.IntervalMin != c.wantIvl {
				t.Fatalf("span=%v: got tier=%s ivl=%d, want tier=%s ivl=%d",
					c.spanMin, got.TierID, got.IntervalMin, c.wantTier, c.wantIvl)
			}
			est := c.spanMin / float64(got.IntervalMin)
			if c.name != "huge" && est > maxPoints {
				t.Fatalf("span=%v: estimated %v points exceeds maxPoints=%d", c.spanMin, est, maxPoints)
			}
		})
	}
}

func TestRawOnlyChoice(t *testing.T) {
	cases := []struct {
		name      string
		spanMin   int
		maxPoints int
		wantIvl   int
	}{
		{"fits at 1min", 300, 500, 1},           // 300/500 -> ceil 1
		{"exact", 1000, 500, 2},                 // 1000/500 = 2
		{"ceil rounds up", 1001, 500, 3},        // 1001/500 = 2.002 -> 3
		{"90d", 129600, 500, 260},               // ceil(129600/500) = 260
		{"100y bounded", 52560000, 500, 105120}, // huge span still bounded
		{"maxPoints clamp", 600, 0, 600},        // maxPoints<1 -> 1, ceil(600/1)=600
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := RawOnlyChoice(c.spanMin, c.maxPoints)
			if got.TierID != "raw" {
				t.Fatalf("tier: got %q want raw", got.TierID)
			}
			if got.IntervalMin != c.wantIvl {
				t.Fatalf("span=%d maxPoints=%d: got ivl=%d want %d", c.spanMin, c.maxPoints, got.IntervalMin, c.wantIvl)
			}
			mp := c.maxPoints
			if mp < 1 {
				mp = 1
			}
			if est := c.spanMin / got.IntervalMin; est > mp {
				t.Fatalf("span=%d: estimated %d points exceeds maxPoints=%d", c.spanMin, est, mp)
			}
		})
	}
}

func TestResolveTierClampsToGranularity(t *testing.T) {
	fam := &config.Family{
		Raw: config.Raw{Table: "job_runs", TimeCol: "run_time"},
		Tiers: map[string]config.Tier{
			"m30": {Table: "job_runs_mv_30_mins", TimeCol: "average_time", GranularityMin: 30},
			"h12": {Table: "job_runs_mv_12_hours", TimeCol: "average_time", GranularityMin: 720},
		},
	}

	// A 12h tier can never produce buckets finer than 720m even if the ladder
	// rung asks for less.
	tbl, col, ivl := ResolveTier(fam, TierChoice{TierID: "h12", IntervalMin: 60})
	if tbl != "job_runs_mv_12_hours" || col != "average_time" || ivl != 720 {
		t.Fatalf("h12 clamp: got table=%s col=%s ivl=%d, want job_runs_mv_12_hours/average_time/720", tbl, col, ivl)
	}

	// raw is 1-minute native granularity; an interval >= 1 passes through.
	tbl, col, ivl = ResolveTier(fam, TierChoice{TierID: "raw", IntervalMin: 5})
	if tbl != "job_runs" || col != "run_time" || ivl != 5 {
		t.Fatalf("raw: got table=%s col=%s ivl=%d, want job_runs/run_time/5", tbl, col, ivl)
	}

	// m30 with a coarser requested interval keeps the requested value (>= gran).
	_, _, ivl = ResolveTier(fam, TierChoice{TierID: "m30", IntervalMin: 360})
	if ivl != 360 {
		t.Fatalf("m30: got ivl=%d, want 360", ivl)
	}
}
