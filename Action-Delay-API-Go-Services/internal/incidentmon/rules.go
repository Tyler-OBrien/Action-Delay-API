// Package incidentmon opens and closes rows in Core's "Incident" table. Once a minute it reads
// the jobs from Postgres and their recent runs from ClickHouse, evaluates a fixed set of rules,
// and keeps at most one active incident per rule ID, posting to Slack when one opens or closes.
// The REST API serves the table at /v2/incidents.
package incidentmon

import (
	"fmt"
	"math"
	"strconv"
	"strings"
	"time"
)

// TargetType is stored as an integer in "Incident"."TargetType" (Core's enum).
type TargetType int

// The values Core's enum has.
const (
	SingleJob  TargetType = 0
	JobType    TargetType = 1
	DataSource TargetType = 2
)

func (t TargetType) String() string {
	switch t {
	case SingleJob:
		return "SingleJob"
	case JobType:
		return "JobType"
	case DataSource:
		return "DataSource"
	}
	return strconv.Itoa(int(t))
}

// Job is a row of Core's "Jobs" table.
type Job struct {
	InternalName  string
	Name          string
	Type          string
	CurrentStatus string
	CurrentMs     *float64
	LastStatus    string
	LastMs        *float64
}

// Baseline is a job's run length over the last two days.
type Baseline struct {
	StdDev float64
	Median float64
}

// Inputs is everything one round of rules needs. A nil map means that read failed, and the rules
// that need it are skipped for the round, leaving their incidents as they are.
type Inputs struct {
	Now           time.Time
	Jobs          []Job
	ErrorCounts   map[string]uint64    // api_errors rows in the last 2 minutes, by job
	Baselines     map[string]Baseline  // by job
	RecentMedians map[string]float64   // median run length over the last 5 minutes, by job
	CronLatest    map[string]time.Time // newest row in cron, by source
	CILatest      map[string]time.Time // newest row in yabs_results, by source
}

// Result is one rule's verdict.
type Result struct {
	RuleID     string // incidents are kept per RuleID; rules that share one share an incident
	InternalID string
	Target     string
	TargetType TargetType
	Type       string
	Violated   bool
	Current    string
	Threshold  string
}

const (
	statusDeployed   = "Deployed"
	statusUndeployed = "Undeployed"
	statusErrored    = "Errored"
	statusAPIError   = "API_Error"

	// ErrorThreshold: more API errors than this in two minutes is an incident.
	ErrorThreshold = 2
	// defaultRunLengthFloor is the least a run length incident needs, in milliseconds.
	defaultRunLengthFloor = 120_000
	// zScoreLimit: how many standard deviations above the floor a run length must be.
	zScoreLimit = 3

	// occasionalFloor is the least a run length incident needs for a job judged run by run, in
	// milliseconds, and occasionalTimes how many times its usual length the run must take.
	// Replayed over 30 days of Google runs to 2026-12-25 these open 6 incidents, all Cloud Armor
	// runs of 6 minutes or more. Twice the usual length would open about 150.
	occasionalFloor = 60_000
	occasionalTimes = 3
)

// runLengthFloors raises the floor for jobs whose run lengths swing more.
var runLengthFloors = map[string]float64{
	"wfp": 600_000, "customhostnames": 600_000, "bunnyedgescript": 600_000, "workeranalytics": 600_000,
}

// fixedMedianLimits replaces both run length rules for a job with one plain test: the median run
// length of the last five minutes is above this many milliseconds.
//
// workerlogs needs it. About eight of its runs a day are recorded at the job's 9,000 second cap
// (the log line never arrived). Each one used to open an incident for exactly two rounds, 253 in
// 30 days, and they push the two-day standard deviation to about 800 seconds, so the usual test
// (floor plus three deviations) would not fire below 43 minutes. Ten minutes over five runs is
// not reached by one lost log line and is reached by a real backlog.
var fixedMedianLimits = map[string]float64{
	"workerlogs": 600_000,
}

// CronSources are the sources in the cron table, each expected at least every five minutes.
var CronSources = []string{"cron-champacct", "greencron-personalacct2", "cron-personalacct", "cron-personalacct2",
	"cron-personalacct3", "cron-personalacct4", "cron-personalacct5", "cron-personalacct6"}

// CISources are the sources in yabs_results and how old their newest row may be.
var CISources = []struct {
	Name string
	Max  time.Duration
}{
	{"githubactions", 2 * time.Hour},
	{"pages", 2 * time.Hour},
	{"workersbuilds", 2 * time.Hour},
	{"cfcontainers", 2 * time.Hour},
	{"blacksmith", 24 * time.Hour}, // runs a few times a day
}

// StalenessLookback is how far back the newest row is looked for. A source with nothing in this
// time counts as never seen.
const StalenessLookback = 7 * 24 * time.Hour

func monitored(job Job) bool {
	if job.InternalName == "cert" || job.InternalName == "cron" {
		return false
	}
	return strings.EqualFold(job.Type, "CloudflareDelay") || strings.EqualFold(job.Type, "BunnyDelay")
}

// occasional jobs run every 2 to 30 minutes, because their providers bill or limit every probe. The
// windows of a few minutes the other rules look at hold one of their runs at most.
func occasional(job Job) bool {
	for _, provider := range []string{"GoogleDelay", "AWSDelay", "FastlyDelay", "AzureDelay", "VercelDelay", "VultrDelay", "GoDaddyDelay"} {
		if strings.EqualFold(job.Type, provider) {
			return true
		}
	}
	return false
}

// evaluateRuns judges an occasional job by its current and previous run. A run that says nothing
// yet gives no verdict, so an open incident stays open until a run shows it is over.
func evaluateRuns(job Job, baselines map[string]Baseline) []Result {
	var results []Result
	base := Result{Target: job.InternalName, TargetType: SingleJob, Type: job.Type}
	failed := func(status string) bool { return status == statusErrored || status == statusAPIError }

	if failed(job.CurrentStatus) || job.CurrentStatus == statusDeployed || !failed(job.LastStatus) {
		result := base
		result.RuleID = job.InternalName + "_errors"
		result.InternalID = result.RuleID
		result.Violated = failed(job.CurrentStatus) && failed(job.LastStatus)
		if result.Violated {
			result.Current = "2 failed runs in a row"
		} else {
			result.Current = "Not failing"
		}
		result.Threshold = "2 failed runs in a row"
		results = append(results, result)
	}

	// Failed runs are stored with length 0: a job that mostly failed has no usual length.
	baseline := baselines[job.InternalName]
	if !(baseline.Median > 0) {
		return results
	}
	limit := math.Max(occasionalFloor, baseline.Median*occasionalTimes)
	length := func(status string, ms *float64, want string) float64 {
		if status != want || ms == nil {
			return 0
		}
		return *ms
	}
	value := length(job.CurrentStatus, job.CurrentMs, statusDeployed)
	if value == 0 && !failed(job.CurrentStatus) {
		// Still running: the previous run stands unless this one has already taken longer.
		value = length(job.LastStatus, job.LastMs, statusDeployed)
		if elapsed := length(job.CurrentStatus, job.CurrentMs, statusUndeployed); elapsed > limit {
			value = math.Max(value, elapsed)
		}
	}
	if value > 0 {
		result := base
		result.RuleID = job.InternalName + "_runlength"
		result.InternalID = result.RuleID
		result.Violated = value > limit
		result.Current, result.Threshold = formatMs(value), formatMs(limit)
		results = append(results, result)
	}
	return results
}

// Evaluate runs every rule and returns the verdicts in a fixed order: per job its error rule,
// its ClickHouse run length rule and its latest-run rule, then the cron sources, then CI.
func Evaluate(in Inputs) []Result {
	var results []Result
	for _, job := range in.Jobs {
		if occasional(job) {
			results = append(results, evaluateRuns(job, in.Baselines)...)
			continue
		}
		if !monitored(job) {
			continue
		}
		base := Result{Target: job.InternalName, TargetType: SingleJob, Type: job.Type}
		if in.ErrorCounts != nil {
			count := in.ErrorCounts[job.InternalName]
			result := base
			result.RuleID = job.InternalName + "_errors"
			result.InternalID = result.RuleID
			result.Violated = count > ErrorThreshold
			result.Current = strconv.FormatUint(count, 10)
			result.Threshold = strconv.Itoa(ErrorThreshold)
			results = append(results, result)
		}
		if in.Baselines == nil {
			continue
		}
		baseline, known := in.Baselines[job.InternalName]
		if !known {
			baseline = Baseline{StdDev: math.NaN(), Median: math.NaN()}
		}
		if in.RecentMedians != nil {
			median, ran := in.RecentMedians[job.InternalName]
			if !ran {
				median = math.NaN()
			}
			result := base
			result.RuleID = job.InternalName + "_runlength"
			result.InternalID = job.InternalName + "_runlength_clickhouse"
			if limit, fixed := fixedMedianLimits[job.InternalName]; fixed {
				result.Violated = median > limit
				result.Current, result.Threshold = formatMs(median), formatMs(limit)
			} else {
				result.Violated, result.Current, result.Threshold = aboveBaseline(job.InternalName, median, baseline)
			}
			results = append(results, result)
		}
		if _, fixed := fixedMedianLimits[job.InternalName]; fixed {
			continue
		}
		if latest, usable := latestRunLength(job); usable {
			result := base
			result.RuleID = job.InternalName + "_runlength"
			result.InternalID = job.InternalName + "_runlength_active"
			if latest > 0 {
				result.Violated, result.Current, result.Threshold = aboveBaseline(job.InternalName, latest, baseline)
			}
			results = append(results, result)
		}
	}
	if in.CronLatest != nil {
		for _, source := range CronSources {
			results = append(results, staleness(in.Now, "cron_table_staleness", source, in.CronLatest, 5*time.Minute))
		}
	}
	if in.CILatest != nil {
		for _, source := range CISources {
			results = append(results, staleness(in.Now, "cicd_monitoring_staleness", source.Name, in.CILatest, source.Max))
		}
	}
	return results
}

// aboveBaseline is the .NET test: the value is above the floor (the larger of a fixed floor and
// twice the two-day median) by more than three two-day standard deviations. No runs (NaN or 0)
// is never a violation.
func aboveBaseline(job string, value float64, baseline Baseline) (violated bool, current, threshold string) {
	floor, overridden := runLengthFloors[job]
	if !overridden {
		floor = defaultRunLengthFloor
	}
	floor = math.Max(floor, baseline.Median*2)
	current = formatMs(value)
	threshold = formatMs(floor + baseline.StdDev*zScoreLimit)
	if math.IsNaN(value) || value == 0 {
		return false, current, threshold
	}
	zScore := math.Abs(value-floor) / baseline.StdDev
	return zScore > zScoreLimit && value > floor, current, threshold
}

// latestRunLength is the longer of the job's current and previous run, counting only runs that
// finished (Deployed or Undeployed). usable is false when a finished run has no length recorded.
func latestRunLength(job Job) (ms float64, usable bool) {
	finished := func(status string) bool { return status == statusDeployed || status == statusUndeployed }
	if finished(job.CurrentStatus) {
		if job.CurrentMs == nil {
			return 0, false
		}
		ms = *job.CurrentMs
	}
	if finished(job.LastStatus) {
		if job.LastMs == nil {
			return 0, false
		}
		ms = math.Max(*job.LastMs, ms)
	}
	return ms, true
}

func staleness(now time.Time, ruleID, source string, latest map[string]time.Time, limit time.Duration) Result {
	result := Result{
		RuleID: ruleID, InternalID: ruleID + "_" + source,
		Target: source, TargetType: DataSource, Type: "cron",
		Threshold: "Within " + formatTimeSpan(limit),
	}
	seen, found := latest[source]
	if !found {
		result.Violated = true
		result.Current = "Never"
		return result
	}
	result.Violated = now.Sub(seen) > limit
	result.Current = seen.UTC().Format("2006-01-02 15:04:05")
	return result
}

func formatMs(value float64) string {
	if math.IsNaN(value) {
		return "NaN"
	}
	return strconv.FormatFloat(value, 'f', 0, 64)
}

// formatTimeSpan prints a duration as .NET prints a TimeSpan: 00:05:00, 02:00:00, 1.00:00:00.
func formatTimeSpan(d time.Duration) string {
	seconds := int64(d / time.Second)
	days := seconds / 86400
	clock := fmt.Sprintf("%02d:%02d:%02d", seconds%86400/3600, seconds%3600/60, seconds%60)
	if days > 0 {
		return fmt.Sprintf("%d.%s", days, clock)
	}
	return clock
}
