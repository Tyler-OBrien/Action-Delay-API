package clickhouse

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"testing"
	"testing/synctest"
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

// Without a limit ClickHouse works on after the visitor has left.
func TestTimeLimit(t *testing.T) {
	f := newFake(t, http.StatusOK, "")
	_, err := f.ColumnTypes(t.Context(), "cron")
	require.NoError(t, err)
	assert.Equal(t, maxQuerySeconds, f.arguments.Get("max_execution_time"))
	assert.Equal(t, "2", f.arguments.Get("readonly"), "without it ClickHouse ignores the next one")
	assert.Equal(t, "1", f.arguments.Get("cancel_http_readonly_queries_on_client_close"))
}

func TestQuestionsWaitForAPlace(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		c := New(connstr.ClickHouse{})
		for range maxQueries {
			c.places <- struct{}{}
		}
		_, err := c.WorkerRuns(t.Context())
		assert.ErrorIs(t, err, ErrBusy)
		gone, leave := context.WithCancel(t.Context())
		leave()
		_, err = c.WorkerRuns(gone)
		assert.ErrorIs(t, err, context.Canceled)
		assert.Len(t, c.places, maxQueries, "a refused question gives no place back")
	})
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
		" WHERE average_time >= {start:DateTime} AND average_time < {end:DateTime}"+
		" AND job_name IN {jobs:Array(String)} AND location_name IN {locations:Array(String)} GROUP BY timePeriod ORDER BY timePeriod", f.sql)

	// The large tables with a row per location are read from the view as soon as it can answer.
	for minutes, table := range map[int]string{15: "job_runs_locations ", 45: "job_runs_locations ", 60: "job_runs_locations_mv_30_mins "} {
		_, width, err := f.Analytics(t.Context(), "CloudflareDelay", []string{"worker"}, []string{"AMS"}, metrics, ago(time.Duration(minutes)*100*time.Minute, 100))
		require.NoError(t, err)
		assert.Equal(t, minutes, width)
		assert.Contains(t, f.sql, " FROM "+table)
	}

	// Nothing to ask about.
	f.sql = ""
	points, minutes, err = f.Analytics(t.Context(), "Perf", []string{"x"}, nil, metrics[:1], ago(time.Hour, 100))
	require.NoError(t, err)
	assert.Equal(t, []Point{}, points)
	assert.Equal(t, 1, minutes)
	assert.Empty(t, f.sql)
}

func TestErrors(t *testing.T) {
	f := newFake(t, 200, `{"jobName":"x","errorHash":"a1","count":2,"timePeriod":"2026-12-26T00:00:00Z"}`)
	points, minutes, err := f.Errors(t.Context(), "AI", []string{"x"}, ago(90*24*time.Hour, 100))
	require.NoError(t, err)
	assert.Equal(t, day, minutes)
	assert.EqualValues(t, 2, points[0].Count)
	assert.Contains(t, f.sql, "count() AS count, toStartOfInterval(run_time, INTERVAL 1440 MINUTE) AS timePeriod FROM api_errors_ai WHERE", "the views mix up the reasons")
}

func TestAnswerRegions(t *testing.T) {
	f := newFake(t, 200, `{"region":"EU","eventCount":9,"timePeriod":"2026-12-26T00:00:00Z"}`)
	_, minutes, err := f.AnswerRegions(t.Context(), "x", []string{"AMS"}, ago(100*time.Hour, 100))
	require.NoError(t, err)
	assert.Equal(t, 60, minutes)
	assert.Contains(t, f.sql, "countMerge(event_count) AS eventCount, toStartOfInterval(average_time, INTERVAL 60 MINUTE) AS timePeriod FROM job_runs_locations_perf_regions_mv_30_mins INNER JOIN")

	f = newFake(t, 200, "")
	_, _, err = f.AnswerRegions(t.Context(), "not in the view", []string{"AMS"}, ago(100*time.Hour, 100))
	require.NoError(t, err)
	assert.Contains(t, f.sql, " FROM job_runs_locations_perf INNER JOIN")
	_, _, err = f.AnswerRegions(t.Context(), "not in the view", []string{"AMS"}, ago(1000*24*time.Hour, 100))
	require.NoError(t, err)
	assert.Contains(t, f.sql, " FROM job_runs_locations_perf_regions_mv_12_hours INNER JOIN", "years of single runs would take too long")
}

func TestFailures(t *testing.T) {
	f := newFake(t, 500, "Code: 60. DB::Exception: Unknown table")
	_, _, err := f.Errors(t.Context(), "AI", []string{"x"}, ago(time.Hour, 100))
	assert.ErrorContains(t, err, "errors: HTTP 500: Code: 60. DB::Exception: Unknown table")

	f.settings.Port = 1
	_, err = f.Quick(t.Context(), "CloudflareDelay", []string{"worker"})
	require.ErrorContains(t, err, "connection refused")
	assert.NotContains(t, err.Error(), "SELECT")
}

func TestQuick(t *testing.T) {
	f := newFake(t, 200, `{"job_name":"worker","period":"2026-12-26 19:01:30","median_run_length":36224}{"job_name":"dns","period":"Last 1 Day","median_run_length":3}`+
		`{"job_name":"worker","period":"Last 30 Days","median_run_length":861}{"job_name":"worker","period":"Last 1 Day","median_run_length":766.5}`)
	rows, err := f.Quick(t.Context(), "CloudflareDelay", []string{"worker", "dns"})
	require.NoError(t, err)
	assert.Equal(t, []Quick{{"dns", "Last 1 Day", "3"}, {"worker", "Last 1 Day", "766.5"}, {"worker", "Last 30 Days", "861"}, {"worker", "2026-12-26 19:01:30", "36224"}}, rows)
	assert.Equal(t, []Quick{{"", "Last 1 Day", "766.5"}, {"", "Last 30 Days", "861"}, {"", "Last 90 Days", "NaN"}, {"", "2026-12-26 19:01:30", "36224"}}, QuickOfJob(rows, "worker"))
	assert.Equal(t, "worker", rows[1].JobName, "the kept rows stay as they are")
	assert.Equal(t, []Quick{{"", "Last 1 Day", "NaN"}, {"", "Last 30 Days", "NaN"}, {"", "Last 90 Days", "NaN"}}, QuickOfJob(nil, "r2"))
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
