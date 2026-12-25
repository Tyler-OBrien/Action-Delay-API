package incidentmon

import (
	"math"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

var now = time.Date(2026, 12, 12, 1, 30, 0, 0, time.UTC)

func ms(v float64) *float64 { return &v }

func deployed(name, jobType string, current, last float64) Job {
	return Job{InternalName: name, Name: name + " job", Type: jobType,
		CurrentStatus: "Deployed", CurrentMs: ms(current), LastStatus: "Deployed", LastMs: ms(last)}
}

func byInternalID(t *testing.T, results []Result, id string) Result {
	t.Helper()
	for _, result := range results {
		if result.InternalID == id {
			return result
		}
	}
	require.Failf(t, "no result", "for %s in %+v", id, results)
	return Result{}
}

func internalIDs(results []Result) []string {
	ids := make([]string, len(results))
	for i, result := range results {
		ids[i] = result.InternalID
	}
	return ids
}

// The numbers in these tests are from the live ClickHouse and Jobs table on 2026-12-12.

func TestWorkerlogsRunAtTheCapIsNotAnIncident(t *testing.T) {
	// A run recorded at the 9,000 second cap, while the five minute median is its usual 25 s.
	// The .NET service opened an incident for this 253 times in 30 days.
	results := Evaluate(Inputs{
		Now:           now,
		Jobs:          []Job{deployed("workerlogs", "CloudflareDelay", 9_001_727, 11_305)},
		Baselines:     map[string]Baseline{"workerlogs": {StdDev: 816_216.7, Median: 25_086}},
		RecentMedians: map[string]float64{"workerlogs": 25_086},
	})
	assert.Equal(t, []string{"workerlogs_runlength_clickhouse"}, internalIDs(results))
	assert.Equal(t, Result{RuleID: "workerlogs_runlength", InternalID: "workerlogs_runlength_clickhouse",
		Target: "workerlogs", TargetType: SingleJob, Type: "CloudflareDelay",
		Violated: false, Current: "25086", Threshold: "600000"}, results[0])
}

func TestWorkerlogsBacklogIsAnIncident(t *testing.T) {
	results := Evaluate(Inputs{
		Now:           now,
		Jobs:          []Job{deployed("workerlogs", "CloudflareDelay", 700_000, 650_000)},
		Baselines:     map[string]Baseline{"workerlogs": {StdDev: 816_216.7, Median: 25_086}},
		RecentMedians: map[string]float64{"workerlogs": 640_000},
	})
	require.Len(t, results, 1)
	assert.True(t, results[0].Violated)
	assert.Equal(t, "640000", results[0].Current)

	results[0] = Evaluate(Inputs{
		Jobs:          []Job{deployed("workerlogs", "CloudflareDelay", 1, 1)},
		Baselines:     map[string]Baseline{},
		RecentMedians: map[string]float64{"workerlogs": 600_000}, // exactly the limit is not over it
	})[0]
	assert.False(t, results[0].Violated)
}

func TestLatestRunAboveBaseline(t *testing.T) {
	// bunnypurge: median 481 ms, deviation 6,095 ms, so the floor is 120 s and the line 138,285 ms.
	in := Inputs{
		Now:           now,
		Jobs:          []Job{deployed("bunnypurge", "BunnyDelay", 512, 140_156)},
		Baselines:     map[string]Baseline{"bunnypurge": {StdDev: 6_095, Median: 481}},
		RecentMedians: map[string]float64{"bunnypurge": 490},
	}
	results := Evaluate(in)
	assert.Equal(t, []string{"bunnypurge_runlength_clickhouse", "bunnypurge_runlength_active"}, internalIDs(results))
	assert.False(t, results[0].Violated, "the five minute median is fine")
	active := results[1]
	assert.Equal(t, "bunnypurge_runlength", active.RuleID, "both rules share one incident")
	assert.True(t, active.Violated, "the previous run was 140 s")
	assert.Equal(t, "140156", active.Current)
	assert.Equal(t, "138285", active.Threshold)

	in.Jobs = []Job{deployed("bunnypurge", "BunnyDelay", 512, 138_000)}
	assert.False(t, Evaluate(in)[1].Violated, "above the floor but within three deviations")
}

func TestRunLengthFloor(t *testing.T) {
	cases := []struct {
		job       string
		baseline  Baseline
		value     float64
		violated  bool
		threshold string
	}{
		{"worker", Baseline{StdDev: 1_015, Median: 845}, 19_770, false, "123045"},
		{"worker", Baseline{StdDev: 1_015, Median: 845}, 123_046, true, "123045"},
		// Twice the median replaces the 120 s floor when it is larger.
		{"logpush", Baseline{StdDev: 1_000, Median: 100_000}, 202_000, false, "203000"},
		{"logpush", Baseline{StdDev: 1_000, Median: 100_000}, 204_000, true, "203000"},
		// The four jobs with a 600 s floor.
		{"wfp", Baseline{StdDev: 99, Median: 529}, 500_000, false, "600297"},
		{"wfp", Baseline{StdDev: 99, Median: 529}, 600_298, true, "600297"},
		{"bunnyedgescript", Baseline{StdDev: 1_400, Median: 2_406}, 300_000, false, "604200"},
		// Every run the same length: anything over the floor counts.
		{"worker", Baseline{StdDev: 0, Median: 845}, 120_001, true, "120000"},
		// No runs in two days: never an incident.
		{"worker", Baseline{StdDev: math.NaN(), Median: math.NaN()}, 999_999_999, false, "NaN"},
	}
	for _, tc := range cases {
		violated, current, threshold := aboveBaseline(tc.job, tc.value, tc.baseline)
		assert.Equal(t, tc.violated, violated, "%s %v", tc.job, tc.value)
		assert.Equal(t, formatMs(tc.value), current)
		assert.Equal(t, tc.threshold, threshold, "%s %v", tc.job, tc.value)
	}
	violated, current, _ := aboveBaseline("worker", math.NaN(), Baseline{StdDev: 1_015, Median: 845})
	assert.False(t, violated, "no runs in the last five minutes")
	assert.Equal(t, "NaN", current)
}

func TestLatestRunOnlyCountsFinishedRuns(t *testing.T) {
	baseline := map[string]Baseline{"worker": {StdDev: 1_000, Median: 800}}
	evaluate := func(job Job) []Result {
		return Evaluate(Inputs{Now: now, Jobs: []Job{job}, Baselines: baseline})
	}
	// cert's live row: the current run is Pending with no length, the last one finished.
	results := evaluate(Job{InternalName: "worker", Type: "CloudflareDelay",
		CurrentStatus: "Pending", LastStatus: "Deployed", LastMs: ms(2_158_480)})
	require.Len(t, results, 1)
	assert.True(t, results[0].Violated)
	assert.Equal(t, "2158480", results[0].Current)

	// Errored runs do not count, however long they were.
	results = evaluate(Job{InternalName: "worker", Type: "CloudflareDelay",
		CurrentStatus: "Errored", CurrentMs: ms(9_000_000), LastStatus: "API_Error", LastMs: ms(9_000_000)})
	require.Len(t, results, 1)
	assert.Equal(t, Result{RuleID: "worker_runlength", InternalID: "worker_runlength_active", Target: "worker", Type: "CloudflareDelay"}, results[0],
		"not violated, and no values: the engine keeps the incident's own")

	// A finished run without a length cannot be judged: no verdict at all.
	assert.Empty(t, evaluate(Job{InternalName: "worker", Type: "CloudflareDelay", CurrentStatus: "Deployed"}))
	// A job that has never run.
	results = evaluate(Job{InternalName: "worker", Type: "CloudflareDelay"})
	require.Len(t, results, 1)
	assert.False(t, results[0].Violated)
}

func TestErrorRule(t *testing.T) {
	results := Evaluate(Inputs{
		Now: now,
		Jobs: []Job{deployed("dns", "CloudflareDelay", 1, 1), deployed("waf", "cloudflaredelay", 1, 1),
			deployed("purge", "CloudflareDelay", 1, 1)},
		ErrorCounts: map[string]uint64{"dns": 2, "waf": 3},
	})
	assert.Equal(t, []string{"dns_errors", "purge_errors", "waf_errors"}, []string{results[0].InternalID, results[2].InternalID, results[1].InternalID})
	dns, waf, purge := byInternalID(t, results, "dns_errors"), byInternalID(t, results, "waf_errors"), byInternalID(t, results, "purge_errors")
	assert.False(t, dns.Violated, "two errors in two minutes are allowed")
	assert.True(t, waf.Violated)
	assert.Equal(t, "3", waf.Current)
	assert.Equal(t, "2", waf.Threshold)
	assert.Equal(t, "waf_errors", waf.RuleID)
	assert.False(t, purge.Violated)
	assert.Equal(t, "0", purge.Current)
}

func TestOnlyDelayJobsAreMonitored(t *testing.T) {
	// Live job types: AI 107, Perf 91, CloudflareDelay 15, BunnyDelay 6. Google, AWS and Fastly
	// jobs have rules of their own, see TestOccasionalJobs.
	results := Evaluate(Inputs{
		Now: now,
		Jobs: []Job{
			deployed("cert", "CloudflareDelay", 2_158_480, 2_158_480), // excluded by name
			deployed("cron", "CloudflareDelay", 60_774, 59_457),       // excluded by name
			deployed("perf-x", "Perf", 999_999, 999_999),
			deployed("ai-x", "AI", 999_999, 999_999),
			deployed("bunnydns", "BunnyDelay", 5_552, 5_552),
		},
		ErrorCounts:   map[string]uint64{"cert": 50},
		Baselines:     map[string]Baseline{"bunnydns": {StdDev: 1_647, Median: 5_552}},
		RecentMedians: map[string]float64{"bunnydns": 5_552},
	})
	assert.Equal(t, []string{"bunnydns_errors", "bunnydns_runlength_clickhouse", "bunnydns_runlength_active"}, internalIDs(results))
}

func TestOccasionalJobs(t *testing.T) {
	// awsdns usually takes 7 s, so its limit is the 60 s floor. googlearmor takes 106 s: 318 s.
	baselines := map[string]Baseline{"awsdns": {Median: 7_000}, "googlearmor": {Median: 106_000}, "googlelb": {Median: 0}}
	const none = "no verdict"
	verdict := func(violated bool) string {
		if violated {
			return "incident"
		}
		return "fine"
	}
	cases := []struct {
		name              string
		job               Job
		errors, runLength string
	}{
		{"usual runs", deployed("awsdns", "AWSDelay", 7_100, 6_200), "fine", "fine"},
		{"ten times slower", deployed("awsdns", "AWSDelay", 70_000, 6_200), "fine", "incident"},
		{"over with the first good run", deployed("awsdns", "AWSDelay", 7_000, 70_000), "fine", "fine"},
		{"slow but usual for this job", deployed("googlearmor", "googledelay", 215_000, 280_000), "fine", "fine"},
		{"slow for this job too", deployed("googlearmor", "GoogleDelay", 420_300, 110_000), "fine", "incident"},
		{"stuck in progress", Job{InternalName: "awsdns", Type: "AWSDelay", CurrentStatus: "Undeployed", CurrentMs: ms(61_000),
			LastStatus: "Deployed", LastMs: ms(7_000)}, "fine", "incident"},
		{"in progress after a slow run", Job{InternalName: "awsdns", Type: "AWSDelay", CurrentStatus: "Undeployed", CurrentMs: ms(3_000),
			LastStatus: "Deployed", LastMs: ms(70_000)}, "fine", "incident"},
		{"one failure", Job{InternalName: "awsdns", Type: "AWSDelay", CurrentStatus: "API_Error",
			LastStatus: "Deployed", LastMs: ms(7_000)}, "fine", none},
		{"two failures", Job{InternalName: "awsdns", Type: "AWSDelay", CurrentStatus: "API_Error", LastStatus: "Errored"}, "incident", none},
		{"starting after a failure", Job{InternalName: "awsdns", Type: "AWSDelay", CurrentStatus: "Pending", LastStatus: "API_Error"}, none, none},
		{"in progress after a failure", Job{InternalName: "awsdns", Type: "AWSDelay", CurrentStatus: "Undeployed", CurrentMs: ms(3_000),
			LastStatus: "API_Error"}, none, none},
		{"working again", Job{InternalName: "awsdns", Type: "AWSDelay", CurrentStatus: "Deployed", CurrentMs: ms(7_000),
			LastStatus: "API_Error"}, "fine", "fine"},
		{"working again after failing for days", deployed("googlelb", "GoogleDelay", 185_000, 185_000), "fine", none},
		{"no runs to compare with", deployed("fastlypurge", "FastlyDelay", 999_999, 999_999), "fine", none},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := map[string]string{"_errors": none, "_runlength": none}
			for _, result := range Evaluate(Inputs{Now: now, Jobs: []Job{tc.job}, Baselines: baselines}) {
				got[result.RuleID[len(tc.job.InternalName):]] = verdict(result.Violated)
			}
			assert.Equal(t, map[string]string{"_errors": tc.errors, "_runlength": tc.runLength}, got)
		})
	}
}

func TestStaleness(t *testing.T) {
	cron := map[string]time.Time{}
	for _, source := range CronSources {
		cron[source] = now.Add(-40 * time.Second)
	}
	cron["cron-personalacct3"] = now.Add(-6 * time.Minute)
	delete(cron, "cron-personalacct6")
	results := Evaluate(Inputs{
		Now:        now,
		CronLatest: cron,
		CILatest: map[string]time.Time{
			"githubactions": now.Add(-18 * time.Minute),
			"pages":         now.Add(-121 * time.Minute),
			"workersbuilds": now.Add(-2 * time.Hour), // exactly at the limit
			"cfcontainers":  now.Add(-14 * time.Minute),
			"blacksmith":    now.Add(-23 * time.Hour), // the live gap was 77 minutes
		},
	})
	require.Len(t, results, len(CronSources)+len(CISources))

	fresh := byInternalID(t, results, "cron_table_staleness_cron-champacct")
	assert.Equal(t, Result{RuleID: "cron_table_staleness", InternalID: "cron_table_staleness_cron-champacct",
		Target: "cron-champacct", TargetType: DataSource, Type: "cron",
		Current: "2026-12-12 01:29:20", Threshold: "Within 00:05:00"}, fresh)
	assert.True(t, byInternalID(t, results, "cron_table_staleness_cron-personalacct3").Violated)
	never := byInternalID(t, results, "cron_table_staleness_cron-personalacct6")
	assert.True(t, never.Violated)
	assert.Equal(t, "Never", never.Current)

	assert.False(t, byInternalID(t, results, "cicd_monitoring_staleness_githubactions").Violated)
	pages := byInternalID(t, results, "cicd_monitoring_staleness_pages")
	assert.True(t, pages.Violated)
	assert.Equal(t, "cicd_monitoring_staleness", pages.RuleID)
	assert.Equal(t, "Within 02:00:00", pages.Threshold)
	assert.False(t, byInternalID(t, results, "cicd_monitoring_staleness_workersbuilds").Violated)
	blacksmith := byInternalID(t, results, "cicd_monitoring_staleness_blacksmith")
	assert.False(t, blacksmith.Violated, "blacksmith has a day")
	assert.Equal(t, "Within 1.00:00:00", blacksmith.Threshold)

	results = Evaluate(Inputs{Now: now, CILatest: map[string]time.Time{"blacksmith": now.Add(-25 * time.Hour)}})
	assert.True(t, byInternalID(t, results, "cicd_monitoring_staleness_blacksmith").Violated)

	// workersbuildsfree stopped on 2026-05-08 and is no longer watched.
	for _, result := range results {
		assert.NotContains(t, result.InternalID, "workersbuildsfree")
	}
}

// The deployed .NET build failed every round on: null value in column "InternalRuleId" of
// relation "Incident" violates not-null constraint (279 times a day), raised by its CI staleness
// rule. Every verdict must carry what the table requires.
func TestEveryVerdictHasWhatTheTableRequires(t *testing.T) {
	results := Evaluate(Inputs{
		Now:           now,
		Jobs:          []Job{deployed("dns", "CloudflareDelay", 1, 1), deployed("workerlogs", "CloudflareDelay", 1, 1)},
		ErrorCounts:   map[string]uint64{},
		Baselines:     map[string]Baseline{},
		RecentMedians: map[string]float64{},
		CronLatest:    map[string]time.Time{},
		CILatest:      map[string]time.Time{},
	})
	require.Len(t, results, 3+2+len(CronSources)+len(CISources))
	seen := map[string]bool{}
	for _, result := range results {
		assert.NotEmpty(t, result.RuleID)
		assert.NotEmpty(t, result.InternalID)
		assert.NotEmpty(t, result.Target)
		assert.NotEmpty(t, result.Type)
		assert.False(t, seen[result.InternalID], "duplicate %s", result.InternalID)
		seen[result.InternalID] = true
	}
}

func TestAFailedReadSkipsOnlyItsRules(t *testing.T) {
	jobs := []Job{deployed("dns", "CloudflareDelay", 1, 1)}
	assert.Empty(t, Evaluate(Inputs{Now: now, Jobs: jobs}), "nothing was read")
	assert.Equal(t, []string{"dns_errors"}, internalIDs(Evaluate(Inputs{Now: now, Jobs: jobs, ErrorCounts: map[string]uint64{}})))
	assert.Equal(t, []string{"dns_runlength_active"},
		internalIDs(Evaluate(Inputs{Now: now, Jobs: jobs, Baselines: map[string]Baseline{}})))
}

func TestFormatTimeSpan(t *testing.T) {
	assert.Equal(t, "00:05:00", formatTimeSpan(5*time.Minute))
	assert.Equal(t, "02:00:00", formatTimeSpan(2*time.Hour))
	assert.Equal(t, "1.00:00:00", formatTimeSpan(24*time.Hour))
	assert.Equal(t, "2.03:04:05", formatTimeSpan(51*time.Hour+4*time.Minute+5*time.Second))
}
