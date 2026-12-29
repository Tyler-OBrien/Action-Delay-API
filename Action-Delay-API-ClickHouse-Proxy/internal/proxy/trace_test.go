package proxy

import (
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"adp-proxy/internal/config"
	"adp-proxy/internal/gql"
	"adp-proxy/internal/obs"
	"adp-proxy/internal/rewrite"

	"github.com/labstack/echo/v4"
	"go.opentelemetry.io/otel/codes"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	"go.opentelemetry.io/otel/sdk/trace/tracetest"
	"go.opentelemetry.io/otel/trace"
)

// The dashboards in scripts/grafana find requests and steps by these names.
func TestTraces(t *testing.T) {
	const series = "SELECT job_name, toStartOfInterval(run_time, INTERVAL 1 MINUTE) AS t, median(run_length) AS m FROM job_runs " +
		"WHERE run_time >= toDateTime(1751328000) AND run_time <= toDateTime(1759104000) AND run_status = 'Deployed' GROUP BY job_name, t"
	const fields = `{"query":"{ a: perf(from:\"2026-12-01T00:00:00Z\", to:\"2026-12-02T00:00:00Z\", maxPoints:48) { points { time } } }"}`
	type want struct {
		route, asked, step, tier, sql string
		failed                        bool
	}
	for name, c := range map[string]struct {
		path, body string
		answer     int
		want       want
	}{
		"graphql":                 {"/api/internal/graphql", fields, 200, want{"/api/internal/graphql", "perf", "graphql perf", "m30", "job_runs_perf_mv_30_mins", false}},
		"graphql, ClickHouse 500": {"/api/internal/graphql", fields, 500, want{"/api/internal/graphql", "perf", "graphql perf", "m30", "job_runs_perf_mv_30_mins", true}},
		"sql":                     {"/", series, 200, want{"/", "job_runs", "sql job_runs", "m30", "job_runs_mv_30_mins", false}},
		"sql, other statement":    {"/", "CREATE USER x IDENTIFIED BY 'secret'", 200, want{"/", "other", "sql other", "", "", false}},
	} {
		t.Run(name, func(t *testing.T) {
			var forwarded http.Header
			up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				forwarded = r.Header
				w.WriteHeader(c.answer)
				_, _ = io.WriteString(w, `{"data":[]}`)
			}))
			defer up.Close()

			cfg, err := config.Load("../../config.yaml")
			if err != nil {
				t.Fatal(err)
			}
			cfg.ClickHouse.Upstream = up.URL
			rec := tracetest.NewSpanRecorder()
			tracer := sdktrace.NewTracerProvider(sdktrace.WithSpanProcessor(rec)).Tracer("test")
			p, err := New(cfg, rewrite.New(cfg), &obs.Obs{Logger: slog.New(slog.DiscardHandler), Tracer: tracer})
			if err != nil {
				t.Fatal(err)
			}
			schema, err := gql.Build(cfg, gql.NewResolver(cfg, p))
			if err != nil {
				t.Fatal(err)
			}
			e := echo.New()
			e.Use(obs.Requests(tracer))
			gql.NewHandler(schema, &cfg.GraphQL).Register(e)
			p.Register(e)
			for _, path := range []string{"/healthz", "/readyz"} { // asked for all the time, so without a trace
				e.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodGet, path, nil))
			}
			e.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodPost, c.path, strings.NewReader(c.body)))

			spans := rec.Ended()
			if len(spans) != 2 {
				t.Fatalf("%d spans, want the request and its step", len(spans))
			}
			step, request := spans[0], spans[1]
			if step.SpanKind() != trace.SpanKindClient || request.SpanKind() != trace.SpanKindServer || step.Parent().SpanID() != request.SpanContext().SpanID() {
				t.Errorf("kinds %v and %v, or the step isn't part of the request", step.SpanKind(), request.SpanKind())
			}
			of := func(s sdktrace.ReadOnlySpan, key string) string {
				for _, a := range s.Attributes() {
					if string(a.Key) == key {
						return a.Value.String()
					}
				}
				return ""
			}
			if got := of(request, "http.route"); got != c.want.route {
				t.Errorf("route %q, want %q", got, c.want.route)
			}
			if got := of(request, "adp.asked"); got != c.want.asked {
				t.Errorf("asked %q, want %q", got, c.want.asked)
			}
			if got := of(request, "http.response.status_code"); got != "200" {
				t.Errorf("status %q", got)
			}
			if step.Name() != c.want.step || of(step, "adp.tier") != c.want.tier || of(step, "db.system.name") != "clickhouse" {
				t.Errorf("step %q from tier %q", step.Name(), of(step, "adp.tier"))
			}
			if got := of(step, "db.query.text"); !strings.Contains(got, c.want.sql) || (c.want.sql == "" && got != "") {
				t.Errorf("SQL kept: %q", got)
			}
			if failed := request.Status().Code == codes.Error; failed != c.want.failed || (step.Status().Code == codes.Error) != c.want.failed {
				t.Errorf("request %v, step %v, want failed: %v", request.Status(), step.Status(), c.want.failed)
			}
			if forwarded.Get("Traceparent") != "" {
				t.Error("ClickHouse got the trace ID, and would write rows for it")
			}
		})
	}
}
