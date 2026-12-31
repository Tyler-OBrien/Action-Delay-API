package api

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/labstack/echo/v5"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"action-delay-api/internal/clickhouse"
	"action-delay-api/internal/connstr"
	"action-delay-api/internal/db"
	"action-delay-api/internal/live"
	"action-delay-api/internal/names"
	"action-delay-api/internal/roster"
	"action-delay-api/internal/signalr"
)

// newTestServer has names and a ClickHouse that gives one answer, but no Postgres.
func newTestServer(t *testing.T, answer string) *echo.Echo {
	ch := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { _, _ = w.Write([]byte(answer)) }))
	t.Cleanup(ch.Close)
	address, err := url.Parse(ch.URL)
	require.NoError(t, err)
	port, _ := strconv.Atoi(address.Port())
	cache := names.Fixed([]db.JobNamesRow{
		{InternalJobName: "worker", JobName: "Worker Script Delay Job", JobType: "CloudflareDelay"},
		{InternalJobName: "dns", JobName: "DNS Delay Job", JobType: "CloudflareDelay"},
		{InternalJobName: "r2", JobName: "R2", JobType: "Perf"},
		{InternalJobName: "@cf/meta/llama-3.1", JobName: "Llama", JobType: "AI"},
	}, []db.LocationNamesRow{{LocationName: "AMS", FriendlyRegionName: "EU"}})
	metrics := prometheus.NewRegistry()
	server := &Server{Names: cache, Roster: roster.New(nil), Hub: live.NewHub(cache, live.NewPlaces(), metrics), OldHub: signalr.NewHub(cache, live.NewPlaces(), metrics), APIKey: "right", ArrivalsKey: "arrivals",
		ClickHouse: clickhouse.New(connstr.ClickHouse{Host: address.Hostname(), Port: port, Database: "default"})}
	return server.Handler(metrics)
}

func get(e *echo.Echo, method, target string, headers ...string) *httptest.ResponseRecorder {
	request := httptest.NewRequest(method, target, nil)
	for i := 0; i < len(headers); i += 2 {
		request.Header.Set(headers[i], headers[i+1])
	}
	recorder := httptest.NewRecorder()
	e.ServeHTTP(recorder, request)
	return recorder
}

func TestCanonical(t *testing.T) {
	for path, want := range map[string]string{
		"/":                                     "/",
		"/v2/jobs/":                             "/v2/jobs",
		"/V2/Jobs/worker/ANALYTICS":             "/v2/jobs/worker/analytics",
		"/v2/jobs/overallanalytics":             "/v2/jobs/OverallAnalytics",
		"/v2/jobs/type/AI":                      "/v2/jobs/type/AI",
		"/v2/jobs/type":                         "/v2/jobs/type",
		"/v2/jobs/@cf/meta/llama-3.1":           "/v2/jobs/@cf%2Fmeta%2Fllama-3.1",
		"/v2/jobs/@cf/meta/llama-3.1/analytics": "/v2/jobs/@cf%2Fmeta%2Fllama-3.1/analytics",
		"/v2/jobs/@cf/meta/llama-3.1/locations/AMS":          "/v2/jobs/@cf%2Fmeta%2Fllama-3.1/locations/AMS",
		"/v2/jobs/@cf%2Fmeta%2Fllama-3.1/analytics":          "/v2/jobs/@cf%2Fmeta%2Fllama-3.1/analytics",
		"/v2/jobs/worker/locations/region/eu/analytics":      "/v2/jobs/worker/locations/region/eu/analytics",
		"/v2/jobs/analytics/type/perf":                       "/v2/jobs/analytics/type/perf",
		"/v2/jobs/analytics/locations/region/EU/a,b":         "/v2/jobs/analytics/locations/region/EU/a,b",
		"/v2/jobs/analytics/locations/region/EU/@cf/a,@cf/b": "/v2/jobs/analytics/locations/region/EU/@cf%2Fa,@cf%2Fb",
		"/v2/jobs/signalr/negotiate":                         "/v2/jobs/signalr/negotiate",
		"/v1/quick/quickanalytics/type/perf/":                "/v1/quick/QuickAnalytics/type/perf",
		"/swagger/assets/swagger-ui.css":                     "/swagger/assets/swagger-ui.css",
	} {
		assert.Equal(t, want, canonical(path), path)
	}
}

func TestAnswers(t *testing.T) {
	e := newTestServer(t, `{"timePeriod":"2026-12-26T10:00:00Z","medianRunLength":700,"eventCount":3,"region":"EU","coloId":20,"runCount":4}`)
	const day = "?StartDateTime=2026-12-25T00:00:00Z&EndDateTime=2026-12-26T00:00:00Z"
	const metric = day + "&Metrics=MedianRunLength"
	for _, test := range []struct {
		target string
		status int
		body   string // a part of it
	}{
		{"/health", 200, `"healthy"`},
		{"/nope", 404, `{"error":{"code":404,"message":"Path not found: (GET: /nope)","type":"path_not_found"}}`},
		{"/v2/jobs/nope", 404, `{"error":{"code":404,"message":"Could not find job","type":"job_not_found"}}`},
		{"/v2/jobs/type/nope", 200, `{"data":[]}`},
		{"/v2/jobs/worker/locations/XXX", 404, `"location_not_found"`},
		{"/v2/live?job=nope", 404, `"job_not_found"`},
		{"/v2/live?type=nope", 404, `"type_not_found"`},
		{"/v2/live", 404, `"type_not_found"`},
		{"/v2/locations/XXX", 404, `"location_not_found"`},
		{"/v1/quick/QuickAnalytics/nope", 404, `"job_not_found"`},
		{"/v1/purge-text/queue", 404, `"job_not_found"`}, // not a purge: its row holds something else

		{"/v2/jobs/worker/locations/ams/analytics" + metric, 200,
			`{"data":{"points":[{"timePeriod":"2026-12-26T10:00:00Z","medianRunLength":700}],"locationName":"AMS","jobName":"worker","groupByMinutesInterval":15}}`},
		{"/v2/jobs/worker/locations/analytics" + metric, 200, `"locationName":"all","jobName":"worker"`},
		{"/v2/jobs/worker/locations/region/eu/analytics" + metric, 200, `"locationName":"eu","jobName":"worker"`},
		{"/v2/jobs/worker/locations/region/xx/analytics" + metric, 404, `"no_locations_for_region"`},
		{"/v2/jobs/analytics/locations/region/EU/worker,DNS,dns" + metric, 200, `"jobName":"worker,dns"`},
		{"/v2/jobs/analytics/locations/region/EU/worker,r2" + metric, 404, `"jobs_of_different_types"`},
		{"/v2/jobs/analytics/type/cloudflaredelay" + metric, 200, `"jobName":"cloudflaredelay"`},
		{"/v2/jobs/analytics/type/nope" + metric, 200, `{"data":{"points":[],"jobName":"nope","groupByMinutesInterval":15}}`},
		{"/v2/jobs/analytics/type/ai" + day, 422, `"At least one field has to be selected"`},
		{"/v2/jobs/@cf/meta/llama-3.1/locations/AMS/analytics" + metric, 200, `"jobName":"@cf/meta/llama-3.1"`},
		{"/v2/jobs/r2/locations/region/EU/requestroutingregionanalytics" + metric, 200,
			`{"points":[{"timePeriod":"2026-12-26T10:00:00Z","region":"EU","eventCount":3}],"regionName":"EU","jobName":"r2"`},
		{"/v2/jobs/worker/locations/region/EU/requestRoutingRegionAnalytics" + metric, 404, `"job_type_not_supported_for_endpoint"`},
		{"/v2/jobs/r2/locations/AMS/coloanalytics" + day, 200, `{"timePeriod":"2026-12-26T10:00:00Z","coloId":20,"runCount":4}`},
		{"/v2/jobs/worker/locations/AMS/coloanalytics" + day, 400, `"not_perf_job"`},

		{"/v2/jobs/worker/locations/analytics", 400, `Missing: 2 Items, Errors: The EndDateTime field is required. || The StartDateTime field is required.","type":"resource_missing"`},
		{"/v2/jobs/worker/locations/analytics" + day, 422, `"Query Params Metrics cannot be empty","type":"bad_query_param"`},
		{"/v2/jobs/worker/locations/analytics" + day + "&Metrics=x", 422, `"bad_query_param"`},
		{"/v2/jobs/worker/locations/analytics" + metric + "&MaxPoints=x", 400, `The value 'x' is not valid for MaxPoints.`},
		{"/v2/jobs/worker/locations/analytics" + metric + "&maxpoints=9", 422, `"bad_input"`},
		{"/v2/jobs/worker/locations/analytics" + metric + "&MaxPoints=251", 422, `"bad_input"`},
		{"/v2/jobs/worker/locations/analytics?metrics=avgrunlength&startdatetime=2026-12-26&enddatetime=2026-12-25", 422, `"End Date cannot be less then Start Date"`},
		{"/v2/jobs/worker/successrate?StartDateTime=2026-10-01&EndDateTime=2026-12-01", 422, `"This endpoint is limited to 31 days."`},
	} {
		answer := get(e, http.MethodGet, test.target)
		assert.Equal(t, test.status, answer.Code, test.target)
		assert.Contains(t, answer.Body.String(), test.body, test.target)
		assert.Equal(t, "application/json; charset=utf-8", answer.Header().Get("Content-Type"), test.target)
		assert.NotEmpty(t, answer.Header().Get("X-ResponseTime-Ms"), test.target)
		assert.Contains(t, answer.Header().Get("Access-Control-Expose-Headers"), "X-Location-Header", test.target)
	}
	for _, method := range []string{http.MethodPost, http.MethodHead, http.MethodOptions} {
		assert.Equal(t, http.StatusMethodNotAllowed, get(e, method, "/v2/jobs").Code, method)
	}
}

func TestFailureHidesDetails(t *testing.T) {
	answer := get(newTestServer(t, "not json"), http.MethodGet, "/v2/jobs/worker/locations/analytics?StartDateTime=2026-12-25&EndDateTime=2026-12-26&Metrics=AvgRunLength")
	assert.Equal(t, http.StatusInternalServerError, answer.Code)
	assert.JSONEq(t, `{"error":{"code":500,"message":"Internal Server Error","type":"internal_error"}}`, answer.Body.String())
	// Without Postgres this handler panics.
	assert.Equal(t, http.StatusInternalServerError, get(newTestServer(t, ""), http.MethodGet, "/v2/locations").Code)
}

func TestKey(t *testing.T) {
	e := newTestServer(t, "")
	for _, path := range []string{"/v2/externaljob/SendJobResult", "/v2/externaljob/IngestMetrics"} {
		assert.Equal(t, http.StatusMethodNotAllowed, get(e, http.MethodGet, path).Code)
		assert.Contains(t, get(e, http.MethodPost, path).Body.String(), `"no_apikey_header"`)
		assert.Contains(t, get(e, http.MethodPost, path, "APIKEY", "wrong").Body.String(), `"invalid_api_key"`)
		assert.Contains(t, get(e, http.MethodPost, path, "APIKEY", "arrivals").Body.String(), `"invalid_api_key"`)
		assert.Contains(t, get(e, http.MethodPost, path, "APIKEY", "right").Body.String(), `"resource_missing"`)
	}
	// The key for results doesn't open this one either: each key does one thing.
	arrivals := "/v2/externaljob/Arrivals"
	assert.Contains(t, get(e, http.MethodPost, arrivals, "APIKEY", "right").Body.String(), `"invalid_api_key"`)
	assert.Contains(t, get(e, http.MethodPost, arrivals, "APIKEY", "arrivals").Body.String(), `"resource_missing"`)
}

// Every address in the documentation must exist, and every address must be in it, except those
// that are left out on purpose.
func TestDocumentation(t *testing.T) {
	var documentation struct {
		Paths map[string]map[string]any `json:"paths"`
	}
	require.NoError(t, json.Unmarshal(swagger, &documentation))
	shape := func(path string) string {
		parts := strings.Split(path, "/")
		for i, part := range parts {
			if strings.HasPrefix(part, ":") || strings.HasPrefix(part, "{") {
				parts[i] = "*"
			}
		}
		return strings.Join(parts, "/")
	}
	documented, served := map[string]bool{}, map[string]bool{}
	for path := range documentation.Paths {
		documented[shape(path)] = true
	}
	e := newTestServer(t, "")
	for _, route := range e.Router().Routes() {
		hidden := route.Path == oldLiveRoute || route.Method != http.MethodGet || strings.HasPrefix(route.Path, "/v1/") || strings.HasPrefix(route.Path, "/.well-known/") || strings.HasPrefix(route.Path, "/swagger")
		if !hidden {
			served[shape(route.Path)] = true
		}
	}
	assert.Equal(t, documented, served)

	assert.Equal(t, "/swagger/index.html", get(e, http.MethodGet, "/swagger/").Header().Get("Location"))
	page := get(e, http.MethodGet, "/swagger/index.html")
	assert.Contains(t, page.Body.String(), "/swagger/assets/swagger-ui-bundle.js")
	assert.NotRegexp(t, `(src|href)="(https?:)?//`, page.Body.String())
	assert.Equal(t, http.StatusOK, get(e, http.MethodGet, "/swagger/assets/swagger-ui-bundle.js", "Accept-Encoding", "gzip").Code)
}

func TestParseDate(t *testing.T) {
	for text, want := range map[string]string{
		"2026-12-26T10:11:12Z": "2026-12-26T10:11:12Z", "2026-12-26T10:11:12.000Z": "2026-12-26T10:11:12Z",
		"2026-12-26T10:11:12+02:00": "2026-12-26T08:11:12Z", "2026-12-26T10:11:12": "2026-12-26T10:11:12Z",
		"2026-12-26 10:11": "2026-12-26T10:11:00Z", "2026-12-26": "2026-12-26T00:00:00Z", "12/26/2026": "2026-12-26T00:00:00Z",
		"Sat, 26 Dec 2026 10:11:12 GMT": "2026-12-26T10:11:12Z", "abc": "", "2026-13-01": "",
	} {
		value, ok := parseDate(text)
		assert.Equal(t, want != "", ok, text)
		if ok {
			assert.Equal(t, want, value.Format(time.RFC3339), text)
		}
	}
}

func TestStreamDeckText(t *testing.T) {
	for ms, want := range map[uint64]string{0: "0s", 1047: "1.047s", 3680: "3.68s", 60_000: "1m", 63_750: "1.063m", 5_400_000: "1.5h", 172_800_000: "2d"} {
		assert.Equal(t, want, lengthText(ms))
	}
	for ago, want := range map[time.Duration]string{
		-time.Second: "0 seconds ago", 0: "0 seconds ago", time.Second: "one second ago", 59 * time.Second: "59 seconds ago", 90 * time.Second: "a minute ago",
		44 * time.Minute: "44 minutes ago", time.Hour: "an hour ago", 5 * time.Hour: "5 hours ago", 30 * time.Hour: "yesterday",
		72 * time.Hour: "3 days ago", 45 * 24 * time.Hour: "one month ago", 100 * 24 * time.Hour: "3 months ago",
		400 * 24 * time.Hour: "one year ago", 800 * 24 * time.Hour: "2 years ago",
	} {
		assert.Equal(t, want, agoText(ago), ago)
	}
}

func TestPrediction(t *testing.T) {
	status := func(s string) *string { return &s }
	length := func(n uint64) *uint64 { return &n }
	row := db.Job{LastRunLengthMs: length(1), CurrentRunLengthMs: length(9000)}
	for current, want := range map[string]uint64{"Deployed": 9000, "Undeployed": 9000, "Pending": 1, "Errored": 1} {
		row.CurrentRunStatus = status(current)
		assert.Equal(t, want, *newJob(row).PredictedLengthMs, current)
	}
	row.CurrentRunStatus, row.CurrentRunLengthMs = status("Undeployed"), length(4000)
	assert.EqualValues(t, 1, *newJob(row).PredictedLengthMs, "too early to say")
	assert.Nil(t, newJob(db.Job{}).PredictedLengthMs)
}

func TestRemember(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var c cache
		loads := 0
		get := func() int {
			value, err := remember(t.Context(), &c, "x", time.Minute, time.Hour, func(context.Context) (int, error) {
				time.Sleep(time.Second)
				loads++
				return loads, nil
			})
			require.NoError(t, err)
			return value
		}
		assert.Equal(t, 1, get())
		assert.Equal(t, 1, get())
		time.Sleep(2 * time.Minute)
		start := time.Now()
		assert.Equal(t, 1, get(), "the old value while a new one is loaded")
		assert.Equal(t, 1, get())
		assert.Zero(t, time.Since(start), "without waiting")
		time.Sleep(2 * time.Second)
		assert.Equal(t, 2, get(), "loaded once")
		time.Sleep(2 * time.Hour)
		assert.Equal(t, 3, get(), "too old to return")
	})
}

// The live updates pass through the same layers as every other answer, which must not hold them back.
func TestLiveUpdates(t *testing.T) {
	cache := names.Fixed([]db.JobNamesRow{{InternalJobName: "worker", JobName: "Worker Script Delay Job", JobType: "CloudflareDelay"}}, nil)
	s := &Server{Names: cache, Roster: roster.New(nil), Hub: live.NewHub(cache, live.NewPlaces(), prometheus.NewRegistry()), OldHub: signalr.NewHub(cache, live.NewPlaces(), prometheus.NewRegistry())}
	server := httptest.NewServer(s.Handler(prometheus.NewRegistry()))
	t.Cleanup(server.Close)
	for question, topic := range map[string]string{"job=WORKER": live.JobTopic("worker"), "type=cloudflaredelay": live.TypeTopic("CloudflareDelay")} {
		response, err := http.Get(server.URL + "/v2/live?" + question)
		require.NoError(t, err)
		t.Cleanup(func() { response.Body.Close() })
		assert.Equal(t, "text/event-stream", response.Header.Get("Content-Type"))
		s.Hub.Publish(topic, "job", "hello")
		const want = "retry: 5000\n\nevent: job\ndata: \"hello\"\n\n"
		got := make([]byte, len(want))
		_, err = io.ReadFull(response.Body, got)
		require.NoError(t, err)
		assert.Equal(t, want, string(got))
	}
	s.Hub.Close()
}

// A visitor who leaves before the answer is not a failed answer.
func TestVisitorLeft(t *testing.T) {
	metrics := prometheus.NewRegistry()
	s := &Server{Names: names.Fixed(nil, nil), Roster: roster.New(nil), Hub: live.NewHub(names.Fixed(nil, nil), live.NewPlaces(), prometheus.NewRegistry()), OldHub: signalr.NewHub(names.Fixed(nil, nil), live.NewPlaces(), prometheus.NewRegistry())}
	e := s.Handler(metrics)
	e.GET("/slow", func(c *echo.Context) error { return fmt.Errorf("query: %w", c.Request().Context().Err()) })
	ctx, leave := context.WithCancel(context.Background())
	leave()
	e.ServeHTTP(httptest.NewRecorder(), httptest.NewRequestWithContext(ctx, http.MethodGet, "/slow", nil))
	families, err := metrics.Gather()
	require.NoError(t, err)
	assert.Contains(t, families[0].String(), `value:"499"`)
}

// A visitor can send any word as method, and each label value stays in memory.
func TestMadeUpMethods(t *testing.T) {
	metrics := prometheus.NewRegistry()
	s := &Server{Names: names.Fixed(nil, nil), Roster: roster.New(nil), Hub: live.NewHub(names.Fixed(nil, nil), live.NewPlaces(), prometheus.NewRegistry()), OldHub: signalr.NewHub(names.Fixed(nil, nil), live.NewPlaces(), prometheus.NewRegistry())}
	e := s.Handler(metrics)
	for _, method := range []string{"FOO", "BAR", "BAZ"} {
		e.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(method, "/v2/jobs", nil))
	}
	families, err := metrics.Gather()
	require.NoError(t, err)
	require.Len(t, families[0].Metric, 1)
	assert.Contains(t, families[0].String(), `value:"other"`)
}
