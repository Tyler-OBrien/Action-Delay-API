package api

import (
	"context"
	"crypto/subtle"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"runtime/debug"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v5"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"

	"action-delay-api/internal/telemetry"
)

// statusLeft is what the numbers and traces show for a visitor who left before the answer. nginx
// uses the same number.
const statusLeft = 499

var tracer = otel.Tracer("action-delay-api/api")

// observe measures every request, adds the headers that all answers have, and turns errors and
// panics into answers. Nothing about the visitor is recorded.
func (s *Server) observe(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c *echo.Context) error {
		start, route, method := time.Now(), c.Path(), knownMethod(c.Request().Method)
		response, err := echo.UnwrapResponse(c.Response())
		if err != nil {
			return err
		}
		response.Before(func() {
			header := response.Header()
			header.Set("X-ResponseTime-Ms", strconv.FormatInt(time.Since(start).Milliseconds(), 10))
			header.Set("X-Action-Delay-API-Version", telemetry.Version)
			// The website reads these. X-Location-Header is added by the web server in front.
			header.Set("Access-Control-Expose-Headers", "X-Location-Header, X-ResponseTime-Ms, X-Action-Delay-API-Version")
		})
		if route == liveRoute || route == oldLiveRoute || isHealthCheck(c) { // open for hours, and asked for all the time
			if err := safely(c, next); err != nil {
				fail(c, err)
			}
			return nil
		}

		if route == "" {
			route = "none"
		}
		ctx, span := tracer.Start(c.Request().Context(), method+" "+route, trace.WithSpanKind(trace.SpanKindServer), trace.WithAttributes(
			attribute.String("http.request.method", method), attribute.String("http.route", route), attribute.String("url.path", c.Request().URL.Path)))
		defer span.End()
		c.SetRequest(c.Request().WithContext(ctx))

		err = safely(c, next)
		if err != nil {
			fail(c, err)
		}
		status := response.Status
		switch {
		case err == nil:
		case ctx.Err() != nil && errors.Is(err, context.Canceled):
			status = statusLeft // not an error of ours
		case status >= http.StatusInternalServerError:
			span.SetStatus(codes.Error, err.Error())
			slog.ErrorContext(ctx, "Request failed", "method", method, "path", c.Request().URL.Path, "error", err)
		}
		span.SetAttributes(attribute.Int("http.response.status_code", status))
		s.duration.WithLabelValues(route, method, strconv.Itoa(status)).Observe(time.Since(start).Seconds())
		return nil
	}
}

// knownMethod keeps the metrics to a fixed number of series: a visitor can send any word as method.
func knownMethod(method string) string {
	switch method {
	case http.MethodGet, http.MethodHead, http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete, http.MethodOptions:
		return method
	}
	return "other"
}

// isHealthCheck also finds the ones of Cloudflare's load balancer, which ask for a normal address
// and are most of the requests.
func isHealthCheck(c *echo.Context) bool {
	agent := c.Request().UserAgent()
	return c.Path() == "/health" || strings.Contains(agent, "Cloudflare-Healthchecks/") || strings.Contains(agent, "Cloudflare-Traffic-Manager/")
}

// safely runs a handler and returns a panic as an error.
func safely(c *echo.Context, handler echo.HandlerFunc) (err error) {
	defer func() {
		if reason := recover(); reason != nil {
			err = fmt.Errorf("panic: %v\n%s", reason, debug.Stack())
		}
	}()
	return handler(c)
}

// needKey refuses requests without the right key.
func needKey(key string) echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c *echo.Context) error {
			keys := c.Request().Header.Values("APIKEY")
			if len(keys) == 0 {
				return newError(http.StatusUnauthorized, "no_apikey_header", "No APIKEY Header")
			}
			if key == "" || subtle.ConstantTimeCompare([]byte(keys[0]), []byte(key)) != 1 {
				return newError(http.StatusUnauthorized, "invalid_api_key", "Invalid API Key.")
			}
			return next(c)
		}
	}
}

// The fixed words of the addresses, by lower case.
var fixedWords = func() map[string]string {
	words := map[string]string{}
	for word := range strings.FieldsSeq("v1 v2 health swagger jobs type streamdeck locations colos iata iataregion idregion incidents" +
		" OverallAnalytics analytics erroranalytics successrate region coloanalytics requestRoutingRegionAnalytics signalr negotiate" +
		" compat CompatibleWorkerScriptDeploymentAnalytics CompatibleWorkerScriptDeploymentCurrentRun quick QuickAnalytics CurrentInfo" +
		" cache cache-tag cache-bunny purge-text externaljob SendJobResult IngestMetrics Arrivals") {
		words[strings.ToLower(word)] = word
	}
	return words
}()

// What can come after a job's name.
var afterJob = []string{"analytics", "erroranalytics", "successrate", "streamdeck", "locations"}

// normalize makes the router accept what the .NET version accepted: capitals in the fixed words, a
// slash at the end, and the slashes in the name of an AI model.
func normalize(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c *echo.Context) error {
		address := c.Request().URL
		address.RawPath = canonical(address.EscapedPath())
		if plain, err := url.PathUnescape(address.RawPath); err == nil {
			address.Path = plain
		}
		return next(c)
	}
}

func canonical(path string) string {
	segments := strings.Split(strings.Trim(path, "/"), "/")
	if segments[0] == "swagger" && len(segments) > 1 { // its files keep their names
		return path
	}
	for i, segment := range segments {
		if word, ok := fixedWords[strings.ToLower(segment)]; ok {
			segments[i] = word
		}
	}
	const job = 2 // where the job's name starts in /v2/jobs/...
	if len(segments) > job+1 && segments[0] == "v2" && segments[1] == "jobs" {
		start, end := job, len(segments)
		switch rest := segments[job:]; {
		case len(rest) > 5 && slices.Equal(rest[:3], []string{"analytics", "locations", "region"}):
			start = job + 4 // the names come after the region
		case fixedWords[strings.ToLower(rest[0])] != "":
			start = end
		default:
			if after := slices.IndexFunc(rest[1:], func(word string) bool { return slices.Contains(afterJob, word) }); after >= 0 {
				end = job + 1 + after
			}
		}
		if start < end {
			segments = slices.Replace(segments, start, end, strings.Join(segments[start:end], "%2F"))
		}
	}
	return "/" + strings.Join(segments, "/")
}
