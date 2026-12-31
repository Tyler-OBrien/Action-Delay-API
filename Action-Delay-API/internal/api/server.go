// Package api is the HTTP side: the addresses, what they accept and what they answer.
package api

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/labstack/echo/v5"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/swaggest/swgui"
	"github.com/swaggest/swgui/v5emb"

	"action-delay-api/internal/clickhouse"
	"action-delay-api/internal/db"
	"action-delay-api/internal/ingest"
	"action-delay-api/internal/live"
	"action-delay-api/internal/names"
	"action-delay-api/internal/roster"
	"action-delay-api/internal/signalr"
)

// Server answers the requests.
type Server struct {
	DB         *db.Queries
	ClickHouse *clickhouse.Client
	Names      *names.Cache
	Roster     *roster.Roster
	Hub        *live.Hub
	OldHub     *signalr.Hub
	Writer     *ingest.Writer
	APIKey     string // for the addresses that write

	ArrivalsKey string // for reporting arrivals only

	cache    cache
	duration *prometheus.HistogramVec
}

//go:embed swagger.json
var swagger []byte

// Handler returns all addresses and registers the metrics.
func (s *Server) Handler(metrics prometheus.Registerer) *echo.Echo {
	s.duration = prometheus.NewHistogramVec(prometheus.HistogramOpts{
		Name:    "adp_api_request_duration_seconds",
		Help:    "Time to answer a request.",
		Buckets: []float64{.001, .0025, .005, .01, .025, .05, .1, .25, .5, 1, 2.5, 5, 10, 30},
	}, []string{"route", "method", "status"})
	metrics.MustRegister(s.duration)

	e := echo.NewWithConfig(echo.Config{
		HTTPErrorHandler: fail,
		Router:           echo.NewRouter(echo.RouterConfig{UnescapePathParamValues: true, OptionsMethodHandler: methodNotAllowed}),
	})
	e.Pre(normalize)
	e.Use(s.observe)

	e.GET("/health", func(c *echo.Context) error { return send(c, http.StatusOK, "healthy") })

	e.GET("/v2/jobs", s.jobs)
	e.GET("/v2/jobs/type/:type", s.jobs)
	e.GET("/v2/jobs/:job", s.job)
	e.GET("/v2/jobs/:job/streamdeck", s.streamDeck)
	e.GET("/v2/jobs/:job/locations", s.jobLocations)
	e.GET("/v2/jobs/:job/locations/:location", s.jobLocation)
	e.GET("/v2/locations", s.locations)
	e.GET("/v2/locations/:location", s.location)
	e.GET("/v2/colos", s.colos)
	e.GET("/v2/colos/iata", s.coloNames)
	e.GET("/v2/colos/iataregion", s.coloRegionsByName)
	e.GET("/v2/colos/idregion", s.coloRegionsByID)
	e.GET("/v2/incidents/type/:type", s.incidents)

	e.GET("/v2/jobs/OverallAnalytics", s.overallAnalytics)
	e.GET("/v2/jobs/analytics/type/:type", s.typeAnalytics)
	e.GET("/v2/jobs/erroranalytics/type/:type", s.typeErrors)
	e.GET("/v2/jobs/analytics/locations/region/:region/:jobs", s.regionAnalytics)
	e.GET("/v2/jobs/:job/analytics", s.jobAnalytics)
	e.GET("/v2/jobs/:job/erroranalytics", s.jobErrors)
	e.GET("/v2/jobs/:job/successrate", s.successRate)
	e.GET("/v2/jobs/:job/locations/analytics", s.allLocationsAnalytics)
	e.GET("/v2/jobs/:job/locations/:location/analytics", s.locationAnalytics)
	e.GET("/v2/jobs/:job/locations/:location/coloanalytics", s.coloAnalytics)
	e.GET("/v2/jobs/:job/locations/region/:region/analytics", s.regionAnalytics)
	e.GET("/v2/jobs/:job/locations/region/:region/requestRoutingRegionAnalytics", s.answerRegions)

	e.GET(liveRoute, s.liveUpdates)
	// For pages from before the change to server-sent events.
	e.GET(oldLiveRoute, echo.WrapHandler(http.HandlerFunc(s.OldHub.Connect)))
	e.POST(oldLiveRoute+"/negotiate", echo.WrapHandler(http.HandlerFunc(s.OldHub.Negotiate)))

	// Addresses of the first version, which are not in the documentation.
	e.GET("/v1/compat/CompatibleWorkerScriptDeploymentAnalytics", s.workerRuns)
	e.GET("/v1/compat/CompatibleWorkerScriptDeploymentCurrentRun", s.currentRun)
	e.GET("/v1/quick/QuickAnalytics/:job", s.quickJob)
	e.GET("/v1/quick/QuickAnalytics/type/:type", s.quickType)
	e.GET("/v1/quick/CurrentInfo/:job", s.currentRun)

	// The files that the purge jobs purge.
	e.GET("/v1/cache", s.purgeText("purge", ""))
	e.GET("/v1/cache-tag", s.purgeText("purgetag", "delay-purge-tag"))
	e.GET("/v1/cache-bunny", s.purgeText("bunnypurge", ""))
	e.GET("/v1/purge-text/:job", s.sharedPurgeText)

	e.POST("/v2/externaljob/SendJobResult", s.saveResult, needKey(s.APIKey))
	e.POST("/v2/externaljob/IngestMetrics", s.saveRows, needKey(s.APIKey))
	e.POST("/v2/externaljob/Arrivals", s.saveArrivals, needKey(s.ArrivalsKey))
	// Fastly asks this before it sends logs to a host. "*" agrees for any of its customers; the key
	// decides who gets in.
	e.GET("/.well-known/fastly/logging/challenge", func(c *echo.Context) error { return c.String(http.StatusOK, "*") })

	page := v5emb.NewHandlerWithConfig(swgui.Config{Title: "Action-Delay-API", SwaggerJSON: "/swagger/v1/swagger.json",
		BasePath: "/swagger/assets", InternalBasePath: "/swagger/assets"})
	e.GET("/swagger", func(c *echo.Context) error { return c.Redirect(http.StatusMovedPermanently, "/swagger/index.html") })
	e.GET("/swagger/index.html", func(c *echo.Context) error {
		c.Request().URL.Path = "/swagger/assets"
		page.ServeHTTP(c.Response(), c.Request())
		return nil
	})
	e.GET("/swagger/assets/*", echo.WrapHandler(page))
	e.GET("/swagger/v1/swagger.json", func(c *echo.Context) error { return c.Blob(http.StatusOK, jsonType, swagger) })
	return e
}

const (
	liveRoute    = "/v2/live"
	oldLiveRoute = "/v2/jobs/signalr"
	jsonType     = "application/json; charset=utf-8"
)

// send answers with JSON.
func send(c *echo.Context, status int, body any) error {
	raw, err := json.Marshal(body)
	if err != nil {
		return err
	}
	return c.Blob(status, jsonType, raw)
}

// data answers with {"data": ...}, the form of every good answer under /v2.
func data(c *echo.Context, body any) error {
	return send(c, http.StatusOK, struct {
		Data any `json:"data"`
	}{body})
}

// apiError is an error the caller gets to see. Any other error becomes a 500 without details.
type apiError struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
	Type    string `json:"type"`

	cause error // for the log only
}

func (e *apiError) Error() string {
	if e.cause != nil {
		return e.Message + ": " + e.cause.Error()
	}
	return e.Message
}

func (e *apiError) Unwrap() error { return e.cause }

func newError(code int, kind, message string) *apiError {
	return &apiError{Code: code, Message: message, Type: kind}
}

var (
	errJob         = newError(http.StatusNotFound, "job_not_found", "Could not find job")
	errLocation    = newError(http.StatusNotFound, "location_not_found", "Could not find location")
	errJobLocation = newError(http.StatusNotFound, "job_location_not_found", "Could not find location job data")
	errType        = newError(http.StatusNotFound, "type_not_found", "Could not find type, ask for a ?type= or a ?job=")
	errBusy        = newError(http.StatusServiceUnavailable, "busy", "Too many requests at once, try again in a moment")
	errInternal    = newError(http.StatusInternalServerError, "internal_error", "Internal Server Error")
)

func methodNotAllowed(*echo.Context) error { return echo.ErrMethodNotAllowed }

// fail answers with an error.
func fail(c *echo.Context, err error) {
	if response, _ := echo.UnwrapResponse(c.Response()); response != nil && response.Committed {
		return
	}
	r := c.Request()
	var answer *apiError
	switch {
	case errors.As(err, &answer):
	case errors.Is(err, clickhouse.ErrBusy):
		answer = errBusy
	case echo.StatusCode(err) == http.StatusNotFound:
		answer = newError(http.StatusNotFound, "path_not_found", fmt.Sprintf("Path not found: (%s: %s)", r.Method, r.URL.Path))
	case echo.StatusCode(err) == http.StatusMethodNotAllowed:
		answer = newError(http.StatusMethodNotAllowed, "method_not_allowed", fmt.Sprintf("Method not allowed: (%s: %s)", r.Method, r.URL.Path))
	default:
		answer = errInternal
	}
	_ = send(c, answer.Code, struct {
		Error *apiError `json:"error"`
	}{answer})
}

// overall is how much the project measures.
type overall struct {
	DelayRuns uint64    `json:"normalJobPerLocationRunsLast24H"`
	PerfRuns  uint64    `json:"perfJobPerLocationRunsLast24H"`
	Jobs      int64     `json:"uniqueJobs"`
	Locations int64     `json:"uniqueLocations"`
	CacheDate time.Time `json:"cacheDate"`
}

func (s *Server) overallAnalytics(c *echo.Context) error {
	numbers, err := remember(c.Request().Context(), &s.cache, "overall", 5*time.Minute, time.Hour, func(ctx context.Context) (o overall, err error) {
		if o.DelayRuns, o.PerfRuns, err = s.ClickHouse.RunsLastDay(ctx); err != nil {
			return o, err
		}
		if o.Jobs, err = s.DB.CountJobsWithoutAI(ctx); err != nil {
			return o, err
		}
		o.Locations, err = s.DB.CountEnabledLocations(ctx)
		o.CacheDate = time.Now().UTC()
		return o, err
	})
	if err != nil {
		return err
	}
	return data(c, numbers)
}
