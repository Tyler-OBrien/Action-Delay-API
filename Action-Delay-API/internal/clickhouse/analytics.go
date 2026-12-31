package clickhouse

import (
	"cmp"
	"context"
	"fmt"
	"math"
	"slices"
	"strconv"
	"strings"
	"time"
)

// Metric is one number per point: a statistic over the length of the runs, or over the latency.
type Metric struct {
	Stat    string // min, max, avg or median
	Latency bool   // of the latency, not the run length
}

// family is where the runs of a job type are kept. "Perf" and "AI" jobs have tables of their own.
type family struct {
	suffix    string // of every table's name
	succeeded string // the run_status of a good run
	latency   string // the job tables' latency column
	runLength bool   // whether runs have a length
}

func familyOf(jobType string) family {
	switch strings.ToLower(jobType) {
	case "ai":
		return family{"_ai", "Success", "average_response_latency", true}
	case "perf":
		return family{"_perf", "Success", "average_response_latency", false}
	default:
		return family{"", "Deployed", "response_latency", true}
	}
}

// interval is a width a point can have. The wider ones are read from tables that ClickHouse keeps
// per half hour and per half day, named after the table of single runs.
type interval struct {
	minutes int
	view    string
}

const (
	halfHour = "_30m"
	halfDay  = "_12h"
)

// medianOf reads the median out of such a table, which keeps three levels of each number at once.
func medianOf(column string) string {
	return "quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_" + column + ")[1]"
}

const day = 24 * 60

var intervals = []interval{
	{1, ""}, {2, ""}, {5, ""}, {10, ""}, {15, ""}, {30, ""}, {45, ""}, {60, ""}, {120, ""},
	{4 * 60, halfHour}, {6 * 60, halfHour}, {12 * 60, halfHour},
	{day, halfDay}, {3 * day, halfDay}, {7 * day, halfDay}, {14 * day, halfDay},
	{21 * day, halfDay}, {28 * day, halfDay}, {30 * day, halfDay},
}

// Range is the time a question covers, and the most points the answer may have.
type Range struct {
	Start, End time.Time
	MaxPoints  int
}

// interval picks the narrowest width that stays within the number of points.
func (r Range) interval() interval {
	for _, candidate := range intervals {
		if r.End.Sub(r.Start).Minutes()/float64(candidate.minutes) <= float64(r.MaxPoints) {
			return candidate
		}
	}
	return intervals[len(intervals)-1]
}

// halfHours is the same width, but read from the half-hour view where that is possible. The tables
// with a row per location are so large that it is several times faster; the small ones are not.
func (i interval) halfHours() interval {
	if i.view == "" && i.minutes%30 == 0 {
		i.view = halfHour
	}
	return i
}

// from is the shared part of every question about a table: a point's time, the table and the
// condition on time. The columns to select go in front of it.
func (i interval) from(table string) string {
	column, after := "run_time", ">"
	if i.view != "" {
		column, after = "average_time", ">=" // the time at which a stretch begins
	}
	return fmt.Sprintf("toStartOfInterval(%[1]s, INTERVAL %[2]d MINUTE) AS timePeriod FROM %[3]s"+
		" WHERE %[1]s %[4]s {start:DateTime} AND %[1]s < {end:DateTime}", column, i.minutes, table+i.view, after)
}

// Point holds the statistics of the runs in one stretch of time. Latency has two names: it is
// called API latency for jobs, and edge latency for locations.
type Point struct {
	TimePeriod time.Time `json:"timePeriod"`
	Undeployed bool      `json:"undeployed,omitempty"` // a run that is still going on

	MinRunLength    *uint64 `json:"minRunLength,omitempty"`
	MaxRunLength    *uint64 `json:"maxRunLength,omitempty"`
	AvgRunLength    *uint64 `json:"avgRunLength,omitempty"`
	MedianRunLength *uint64 `json:"medianRunLength,omitempty"`

	MinAPILatency    *uint64 `json:"minApiResponseLatency,omitempty"`
	MaxAPILatency    *uint64 `json:"maxApiResponseLatency,omitempty"`
	AvgAPILatency    *uint64 `json:"avgApiResponseLatency,omitempty"`
	MedianAPILatency *uint64 `json:"medianApiResponseLatency,omitempty"`

	MinEdgeLatency    *uint64 `json:"minEdgeResponseLatency,omitempty"`
	MaxEdgeLatency    *uint64 `json:"maxEdgeResponseLatency,omitempty"`
	AvgEdgeLatency    *uint64 `json:"avgEdgeResponseLatency,omitempty"`
	MedianEdgeLatency *uint64 `json:"medianEdgeResponseLatency,omitempty"`
}

// SetRunLength gives the point one run's length for each metric that is about the run length.
func (p *Point) SetRunLength(metrics []Metric, length uint64) {
	fields := map[string]**uint64{"min": &p.MinRunLength, "max": &p.MaxRunLength, "avg": &p.AvgRunLength, "median": &p.MedianRunLength}
	for _, metric := range metrics {
		if !metric.Latency {
			*fields[metric.Stat] = &length
		}
	}
}

// Analytics returns the metrics of the good runs of some jobs, which all have the same type, and
// the width of a point in minutes. With locations it is about those locations' share of the runs.
func (c *Client) Analytics(ctx context.Context, jobType string, jobs, locations []string, metrics []Metric, r Range) ([]Point, int, error) {
	runs := familyOf(jobType)
	table, latency, latencyName, width := "job_runs"+runs.suffix, runs.latency, "ApiResponseLatency", r.interval()
	if locations != nil {
		table, latency, latencyName, width = "job_runs_locations"+runs.suffix, "response_latency", "EdgeResponseLatency", width.halfHours()
	}

	var columns []string
	for _, metric := range metrics {
		column, name := "run_length", "RunLength"
		if metric.Latency {
			column, name = latency, latencyName
		} else if !runs.runLength {
			continue
		}
		value := metric.Stat + "(" + column + ")"
		if width.view != "" {
			value = metric.Stat + "Merge(" + metric.Stat + "_" + column + ")"
			if metric.Stat == "median" {
				value = medianOf(column)
			}
		}
		columns = append(columns, "toUInt64(round("+value+")) AS "+metric.Stat+name)
	}
	if len(columns) == 0 || len(jobs) == 0 {
		return []Point{}, width.minutes, nil
	}

	sql := "SELECT " + strings.Join(columns, ", ") + ", " + width.from(table) + " AND job_name IN {jobs:Array(String)}"
	values := params{"start": r.Start, "end": r.End, "jobs": jobs}
	if width.view == "" {
		sql += " AND run_status = {succeeded:String}"
		values["succeeded"] = runs.succeeded
	}
	if locations != nil {
		sql += " AND location_name IN {locations:Array(String)}"
		values["locations"] = locations
	}
	points, err := query[Point](ctx, c, "analytics", sql+" GROUP BY timePeriod ORDER BY timePeriod", values)
	return points, width.minutes, err
}

// ErrorPoint counts how often a job failed for one reason.
type ErrorPoint struct {
	TimePeriod time.Time `json:"timePeriod"`
	JobName    string    `json:"jobName"`
	ErrorHash  string    `json:"errorHash"`
	Count      uint64    `json:"count"`
}

// Errors counts the failures of some jobs, which all have the same type.
func (c *Client) Errors(ctx context.Context, jobType string, jobs []string, r Range) ([]ErrorPoint, int, error) {
	// Always from the single failures: the views add up failures of the same place and time under one
	// of their reasons.
	width := interval{minutes: r.interval().minutes}
	if len(jobs) == 0 {
		return []ErrorPoint{}, width.minutes, nil
	}
	points, err := query[ErrorPoint](ctx, c, "errors", "SELECT job_name AS jobName, error_hash AS errorHash, count() AS count, "+
		width.from("api_errors"+familyOf(jobType).suffix)+
		" AND job_name IN {jobs:Array(String)} GROUP BY timePeriod, jobName, errorHash ORDER BY timePeriod, jobName, errorHash",
		params{"start": r.Start, "end": r.End, "jobs": jobs})
	return points, width.minutes, err
}

// SuccessPoint counts the runs, and those that were good.
type SuccessPoint struct {
	TimePeriod   time.Time `json:"timePeriod"`
	SuccessCount uint64    `json:"successCount"`
	TotalCount   uint64    `json:"totalCount"`
	SuccessRate  float64   `json:"successRate"` // percent, two decimals
}

// Successes counts a job's good runs. With leaveOutOurs, runs that failed because of this project
// and not because of the provider don't count.
func (c *Client) Successes(ctx context.Context, jobType, job string, leaveOutOurs bool, r Range) ([]SuccessPoint, int, error) {
	runs, width := familyOf(jobType), r.interval()
	condition := ""
	if leaveOutOurs {
		condition = " AND outcome NOT IN ('job_error', 'probe_degraded')"
	}
	// Always from the single runs: the views only hold the good ones.
	points, err := query[SuccessPoint](ctx, c, "successes", fmt.Sprintf(
		"SELECT toStartOfInterval(run_time, INTERVAL %d MINUTE) AS timePeriod, countIf(run_status = {succeeded:String}) AS successCount, count() AS totalCount"+
			" FROM job_runs%s WHERE run_time > {start:DateTime} AND run_time < {end:DateTime} AND job_name = {job:String}%s"+
			" GROUP BY timePeriod ORDER BY timePeriod", width.minutes, runs.suffix, condition),
		params{"start": r.Start, "end": r.End, "job": job, "succeeded": runs.succeeded})
	for i := range points {
		points[i].SuccessRate = Percent(points[i].SuccessCount, points[i].TotalCount)
	}
	return points, width.minutes, err
}

// Percent is a share in percent with two decimals. The whole must not be zero.
func Percent(part, whole uint64) float64 {
	return math.RoundToEven(float64(part)/float64(whole)*10000) / 100
}

// RegionPoint counts the requests that were answered in one region.
type RegionPoint struct {
	TimePeriod time.Time `json:"timePeriod"`
	Region     string    `json:"region"`
	EventCount uint64    `json:"eventCount"`
}

// AnswerRegions counts where in the world the requests from some locations were answered. Only
// "Perf" jobs keep this.
func (c *Client) AnswerRegions(ctx context.Context, job string, locations []string, r Range) ([]RegionPoint, int, error) {
	ask := func(width interval) ([]RegionPoint, error) {
		table, count := "job_runs_locations_perf", "count()"
		if width.view != "" {
			table, count = "job_runs_locations_perf_regions", "countMerge(event_count)"
			width.view = map[string]string{halfHour: "_mv_30_mins", halfDay: "_mv_12_hours"}[width.view]
		}
		from := strings.Replace(width.from(table), " WHERE ", " INNER JOIN colo_data_from_pg AS colo ON location_id = toString(colo.ColoId) WHERE ", 1)
		return query[RegionPoint](ctx, c, "answer regions", "SELECT colo.FriendlyRegionName AS region, "+count+" AS eventCount, "+from+
			" AND job_name = {job:String} AND location_name IN {locations:Array(String)} GROUP BY timePeriod, region ORDER BY timePeriod, region",
			params{"start": r.Start, "end": r.End, "job": job, "locations": locations})
	}
	width := r.interval()
	points, err := ask(width.halfHours())
	if err == nil && len(points) == 0 && width != width.halfHours() {
		points, err = ask(width) // the views only hold the jobs that the routing page shows
	}
	return points, width.minutes, err
}

// ColoPoint is the latency of the requests that one data center answered.
type ColoPoint struct {
	TimePeriod    time.Time `json:"timePeriod"`
	ColoID        uint32    `json:"coloId"`
	RunCount      uint64    `json:"runCount,omitempty"`
	MedianLatency uint64    `json:"medianLatency,omitempty"`
	AvgLatency    uint64    `json:"avgLatency,omitempty"`
}

// Colos returns the latency per data center for a "Perf" job and location.
func (c *Client) Colos(ctx context.Context, job, location string, r Range) ([]ColoPoint, int, error) {
	minutes := max(5, int(math.Ceil(r.End.Sub(r.Start).Minutes()/float64(r.MaxPoints)))) // the view is per 5 minutes
	points, err := query[ColoPoint](ctx, c, "colos", fmt.Sprintf(
		"SELECT toUInt32OrZero(location_id) AS coloId, toStartOfInterval(time_bucket, INTERVAL %d MINUTE) AS timePeriod, sum(run_count) AS runCount,"+
			" toUInt64(round(quantileMerge(0.5)(median_latency))) AS medianLatency, intDivOrZero(sum(sum_latency), runCount) AS avgLatency"+
			" FROM job_runs_locations_perf_colo_5m WHERE time_bucket > {start:DateTime} AND time_bucket < {end:DateTime}"+
			" AND job_name = {job:String} AND location_name = {location:String} AND coloId > 0"+
			" GROUP BY location_id, timePeriod ORDER BY timePeriod, location_id", minutes),
		params{"start": r.Start, "end": r.End, "job": job, "location": location})
	return points, minutes, err
}

// RunsLastDay counts the checks made from all locations in the last 24 hours.
func (c *Client) RunsLastDay(ctx context.Context) (delay, perf uint64, err error) {
	rows, err := query[struct{ Delay, Perf uint64 }](ctx, c, "runs last day",
		"SELECT (SELECT count() FROM job_runs_locations WHERE run_time >= now() - INTERVAL 1 DAY) AS delay,"+
			" (SELECT count() FROM job_runs_locations_perf WHERE run_time >= now() - INTERVAL 1 DAY) AS perf", nil)
	if err != nil {
		return 0, 0, err
	}
	return rows[0].Delay, rows[0].Perf, nil
}

// Quick is a row of the old "quick analytics": the median of a period, or the worst run of the
// last day, whose period is its time.
type Quick struct {
	JobName string `json:"job_name,omitempty"`
	Period  string `json:"period"`
	Median  Text   `json:"median_run_length"`
}

// Text is a number that the old addresses give as text. No runs is "NaN".
type Text string

// UnmarshalJSON implements json.Unmarshaler.
func (t *Text) UnmarshalJSON(raw []byte) error {
	if string(raw) == "null" {
		*t = "NaN"
		return nil
	}
	number, err := strconv.ParseFloat(string(raw), 64)
	*t = Text(strconv.FormatFloat(number, 'f', -1, 64))
	return err
}

// quickPeriods are in the order of the answers. The worst run comes after them.
var quickPeriods = []string{"Last 1 Day", "Last 30 Days", "Last 90 Days"}

// Quick returns the medians of each job of a type for the last 1, 30 and 90 days, and its worst
// run. For a job without runs there are no rows.
func (c *Client) Quick(ctx context.Context, jobType string, jobs []string) ([]Quick, error) {
	runs := familyOf(jobType)
	column := "run_length"
	if runs.suffix != "" {
		column = runs.latency
	}
	median := func(period, view, days string) string {
		return "SELECT job_name, '" + period + "' AS period, " + medianOf(column) + " AS median_run_length FROM job_runs" + runs.suffix + view +
			" WHERE job_name IN {jobs:Array(String)} AND average_time > now() - INTERVAL " + days + " DAY GROUP BY job_name UNION ALL "
	}
	rows, err := query[Quick](ctx, c, "quick analytics",
		median(quickPeriods[0], halfHour, "1")+median(quickPeriods[1], halfDay, "30")+median(quickPeriods[2], halfDay, "90")+
			"SELECT * FROM (SELECT job_name, formatDateTime(run_time, '%F %T'), toFloat64("+column+") FROM job_runs"+runs.suffix+
			" WHERE job_name IN {jobs:Array(String)} AND run_status = {succeeded:String} AND run_time > now() - INTERVAL 1 DAY"+
			" ORDER BY "+column+" DESC, run_time DESC LIMIT 1 BY job_name)",
		params{"jobs": jobs, "succeeded": runs.succeeded})
	rank := func(row Quick) int {
		if i := slices.Index(quickPeriods, row.Period); i >= 0 {
			return i
		}
		return len(quickPeriods)
	}
	slices.SortFunc(rows, func(a, b Quick) int { // ClickHouse gives the periods in any order
		return cmp.Or(cmp.Compare(rank(a), rank(b)), strings.Compare(a.JobName, b.JobName))
	})
	return rows, err
}

// QuickOfJob picks one job's rows and leaves out its name. A period without runs is "NaN".
func QuickOfJob(rows []Quick, job string) []Quick {
	var own []Quick
	for _, period := range quickPeriods {
		own = append(own, Quick{Period: period, Median: "NaN"})
	}
	for _, row := range rows {
		if row.JobName != job {
			continue
		}
		row.JobName = ""
		if i := slices.Index(quickPeriods, row.Period); i >= 0 {
			own[i] = row
		} else {
			own = append(own, row)
		}
	}
	return own
}

// WorkerRun is a run of the "worker" job, in the form its first dashboard read.
type WorkerRun struct {
	Time     string `json:"t"` // milliseconds since 1970, as text
	Length   uint64 `json:"workers_deploy_lag"`
	RunTime  int64  `json:"run_time"`
	Deployed string `json:"deployed"`
}

// WorkerRuns returns the good runs of the "worker" job in the last three hours.
func (c *Client) WorkerRuns(ctx context.Context) ([]WorkerRun, error) {
	return query[WorkerRun](ctx, c, "worker runs",
		"SELECT toUnixTimestamp(job_runs.run_time) * 1000 AS run_time, toString(run_time) AS t, run_length AS workers_deploy_lag, 'true' AS deployed"+
			" FROM job_runs WHERE job_runs.run_time >= now() - INTERVAL 3 HOUR AND job_name = 'worker' AND run_status = 'Deployed' ORDER BY run_time", nil)
}
