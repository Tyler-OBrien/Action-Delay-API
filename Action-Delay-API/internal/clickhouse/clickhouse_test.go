package clickhouse

import (
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"action-delay-api/internal/connstr"
)

// fake is a ClickHouse that gives one answer and keeps what it was asked.
type fake struct {
	*Client
	sql       string
	arguments url.Values
}

func newFake(t *testing.T, status int, answer string) *fake {
	f := &fake{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		f.sql, f.arguments = string(body), r.URL.Query()
		w.WriteHeader(status)
		_, _ = w.Write([]byte(answer))
	}))
	t.Cleanup(server.Close)
	address, err := url.Parse(server.URL)
	require.NoError(t, err)
	port, _ := strconv.Atoi(address.Port())
	f.Client = New(connstr.ClickHouse{Host: address.Hostname(), Port: port, User: "u", Password: "p", Database: "default"})
	return f
}

var now = time.Date(2026, 12, 26, 12, 0, 0, 0, time.UTC)

func ago(d time.Duration, points int) Range {
	return Range{Start: now.Add(-d), End: now, MaxPoints: points}
}

func TestInterval(t *testing.T) {
	for _, test := range []struct {
		r       Range
		minutes int
		view    string
	}{
		{ago(time.Hour, 100), 1, ""},
		{ago(100*time.Minute, 100), 1, ""},
		{ago(101*time.Minute, 100), 2, ""},
		{ago(24*time.Hour, 100), 15, ""},
		{ago(24*time.Hour, 10), 240, "_mv_30_mins"},
		{ago(30*24*time.Hour, 100), 720, "_mv_30_mins"},
		{ago(90*24*time.Hour, 100), day, "_mv_12_hours"},
		{ago(20*365*24*time.Hour, 10), 30 * day, "_mv_12_hours"},
	} {
		assert.Equal(t, interval{test.minutes, test.view}, test.r.interval(), test.r)
	}
}

func TestAnalytics(t *testing.T) {
	metrics := []Metric{{"median", false}, {"avg", true}}
	f := newFake(t, 200, `{"medianRunLength":766,"avgApiResponseLatency":0,"timePeriod":"2026-12-26T10:00:00Z"}`+"\n")
	points, minutes, err := f.Analytics(t.Context(), "CloudflareDelay", []string{"worker", "it's"}, nil, metrics, ago(time.Hour, 100))
	require.NoError(t, err)
	assert.Equal(t, 1, minutes)
	require.Len(t, points, 1)
	assert.EqualValues(t, 766, *points[0].MedianRunLength)
	assert.EqualValues(t, 0, *points[0].AvgAPILatency, "zero is a value")
	assert.Nil(t, points[0].MinRunLength)
	assert.Equal(t, "SELECT toUInt64(round(median(run_length))) AS medianRunLength, toUInt64(round(avg(response_latency))) AS avgApiResponseLatency,"+
		" toStartOfInterval(run_time, INTERVAL 1 MINUTE) AS timePeriod FROM job_runs WHERE run_time > {start:DateTime} AND run_time < {end:DateTime}"+
		" AND job_name IN {jobs:Array(String)} AND run_status = {succeeded:String} GROUP BY timePeriod ORDER BY timePeriod", f.sql)
	assert.Equal(t, `['worker','it\'s']`, f.arguments.Get("param_jobs"))
	assert.Equal(t, "2026-12-26 11:00:00", f.arguments.Get("param_start"))
	assert.Equal(t, "Deployed", f.arguments.Get("param_succeeded"))

	// Wide points come from a view, "Perf" jobs have no run length and locations another latency.
	_, _, err = f.Analytics(t.Context(), "perf", []string{"x"}, []string{"AMS"}, metrics, ago(24*time.Hour, 10))
	require.NoError(t, err)
	assert.Equal(t, "SELECT toUInt64(round(avgMerge(avg_response_latency))) AS avgEdgeResponseLatency,"+
		" toStartOfInterval(average_time, INTERVAL 240 MINUTE) AS timePeriod FROM job_runs_locations_perf_mv_30_mins"+
		" WHERE average_time > {start:DateTime} AND average_time < {end:DateTime}"+
		" AND job_name IN {jobs:Array(String)} AND location_name IN {locations:Array(String)} GROUP BY timePeriod ORDER BY timePeriod", f.sql)

	// Nothing to ask about.
	f.sql = ""
	points, minutes, err = f.Analytics(t.Context(), "Perf", []string{"x"}, nil, metrics[:1], ago(time.Hour, 100))
	require.NoError(t, err)
	assert.Equal(t, []Point{}, points)
	assert.Equal(t, 1, minutes)
	assert.Empty(t, f.sql)
}

func TestFailures(t *testing.T) {
	f := newFake(t, 500, "Code: 60. DB::Exception: Unknown table")
	_, _, err := f.Errors(t.Context(), "AI", []string{"x"}, ago(time.Hour, 100))
	assert.ErrorContains(t, err, "errors: HTTP 500: Code: 60. DB::Exception: Unknown table")

	f.settings.Port = 1
	_, err = f.QuickJob(t.Context(), "worker")
	require.ErrorContains(t, err, "connection refused")
	assert.NotContains(t, err.Error(), "SELECT")
}

func TestQuick(t *testing.T) {
	f := newFake(t, 200, `{"period":"2026-12-26 19:01:30","median_run_length":36224}{"period":"Last 90 Days","median_run_length":null}`+
		`{"period":"Last 1 Day","median_run_length":766.5}{"period":"Last 30 Days","median_run_length":861}`)
	rows, err := f.QuickJob(t.Context(), "worker")
	require.NoError(t, err)
	assert.Equal(t, []Quick{{"", "Last 1 Day", "766.5"}, {"", "Last 30 Days", "861"}, {"", "Last 90 Days", "NaN"}, {"", "2026-12-26 19:01:30", "36224"}}, rows)
}

func TestSuccesses(t *testing.T) {
	f := newFake(t, 200, `{"timePeriod":"2026-12-26T10:00:00Z","successCount":2,"totalCount":3}`)
	points, _, err := f.Successes(t.Context(), "AI", "x", true, ago(time.Hour, 100))
	require.NoError(t, err)
	assert.Equal(t, 66.67, points[0].SuccessRate)
	assert.Contains(t, f.sql, "FROM job_runs_ai WHERE")
	assert.Contains(t, f.sql, "outcome NOT IN ('job_error', 'probe_degraded')")
}

func TestInsert(t *testing.T) {
	f := newFake(t, 200, "")
	require.NoError(t, f.Insert(t.Context(), "cron", [][]byte{[]byte(`{"a":1}`), []byte(`{"a":2}`)}))
	assert.Equal(t, "{\"a\":1}\n{\"a\":2}", f.sql)
	assert.Equal(t, "INSERT INTO `cron` FORMAT JSONEachRow", f.arguments.Get("query"))
}
