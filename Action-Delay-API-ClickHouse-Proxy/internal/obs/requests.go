package obs

import (
	"net/http"

	"github.com/labstack/echo/v4"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"
)

// AskedKey says on a request what it was about: GraphQL fields, or the table of a SQL question.
const AskedKey = attribute.Key("adp.asked")

// Requests makes a trace of each request, with the names the REST API uses, so that the same
// dashboards show both. A trace ID sent along is ignored: the GraphQL side is public.
func Requests(tracer trace.Tracer) echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) error {
			req, route := c.Request(), c.Path()
			if route == "/healthz" || route == "/readyz" {
				return next(c)
			}
			ctx, span := tracer.Start(req.Context(), req.Method+" "+route, trace.WithSpanKind(trace.SpanKindServer), trace.WithAttributes(
				attribute.String("http.request.method", req.Method), attribute.String("http.route", route), attribute.String("url.path", req.URL.Path)))
			defer span.End()
			c.SetRequest(req.WithContext(ctx))

			err := next(c)
			if err != nil {
				c.Error(err) // writes the answer now, so that its status is known here
			}
			status := c.Response().Status
			span.SetAttributes(attribute.Int("http.response.status_code", status))
			if status >= http.StatusInternalServerError {
				span.SetStatus(codes.Error, http.StatusText(status))
			}
			return err
		}
	}
}
