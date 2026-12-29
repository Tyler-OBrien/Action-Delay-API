// Package obs wires the proxy's observability: structured logging, Sentry
// error/perf reporting, and OpenTelemetry traces+metrics. Everything degrades to a safe
// no-op so the proxy runs locally with zero configuration.
package obs

import (
	"context"
	"io"
	"log/slog"
	"os"
	"strconv"
	"sync/atomic"
	"time"

	"adp-proxy/internal/config"

	"github.com/getsentry/sentry-go"
	sentryotel "github.com/getsentry/sentry-go/otel"
	sentryotlp "github.com/getsentry/sentry-go/otel/otlp"
	"go.opentelemetry.io/contrib/exporters/autoexport"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/metric"
	sdkmetric "go.opentelemetry.io/otel/sdk/metric"
	"go.opentelemetry.io/otel/sdk/resource"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	semconv "go.opentelemetry.io/otel/semconv/v1.26.0"
	"go.opentelemetry.io/otel/trace"
)

// Obs holds the initialized telemetry handles and the instruments the proxy
// records against.
type Obs struct {
	Logger        *slog.Logger
	Tracer        trace.Tracer
	SentryEnabled bool

	Queries     metric.Int64Counter
	RewriteDur  metric.Float64Histogram
	UpstreamDur metric.Float64Histogram

	UpstreamReadRows   metric.Int64Histogram
	UpstreamReadBytes  metric.Int64Histogram
	UpstreamResultRows metric.Int64Histogram
	UpstreamServerDur  metric.Float64Histogram
	RequestDur         metric.Float64Histogram

	tp *sdktrace.TracerProvider
	mp *sdkmetric.MeterProvider
}

// Init builds the logger, Sentry client, and OTel providers from config + env.
// The returned Obs is always non-nil on success; call Shutdown to flush.
func Init(ctx context.Context, cfg *config.Config) (*Obs, error) {
	o := &Obs{}
	o.Logger = newLogger(cfg.Logging)
	slog.SetDefault(o.Logger)

	o.SentryEnabled = initSentry(cfg)
	switch {
	case o.SentryEnabled:
		o.Logger.Info("sentry enabled", "environment", cfg.Sentry.Environment)
	case cfg.Sentry.DSN == "":
		o.Logger.Info("sentry disabled: no DSN configured")
	}

	res, err := resource.New(ctx,
		resource.WithAttributes(semconv.ServiceName(cfg.OTel.ServiceName)),
		resource.WithHost(),
		resource.WithFromEnv(),
		resource.WithTelemetrySDK(),
	)
	if err != nil {
		return nil, err
	}

	if err := o.initTraces(ctx, res, cfg); err != nil {
		return nil, err
	}
	if err := o.initMetrics(ctx, res); err != nil {
		return nil, err
	}
	if err := o.initInstruments(); err != nil {
		return nil, err
	}
	return o, nil
}

func (o *Obs) initTraces(ctx context.Context, res *resource.Resource, cfg *config.Config) error {
	// To a collector when OTEL_TRACES_EXPORTER is set; otherwise a silent noop
	// (never stdout — see noopSpanExporter).
	exp, err := autoexport.NewSpanExporter(ctx,
		autoexport.WithFallbackSpanExporter(func(context.Context) (sdktrace.SpanExporter, error) {
			return noopSpanExporter{}, nil
		}),
	)
	if err != nil {
		return err
	}
	opts := []sdktrace.TracerProviderOption{
		sdktrace.WithResource(res),
		sdktrace.WithBatcher(exp),
	}
	// Ship spans straight to Sentry over OTLP/HTTP (endpoint + auth derived from
	// the DSN); no collector required.
	if o.SentryEnabled {
		sentryExp, err := sentryotlp.NewTraceExporter(ctx, cfg.Sentry.DSN)
		if err != nil {
			return err
		}
		opts = append(opts, sdktrace.WithBatcher(sentryExp))
	}
	o.tp = sdktrace.NewTracerProvider(opts...)
	otel.SetTracerProvider(o.tp)

	// A collector that is down is reported once a minute at most, not for every batch.
	var next atomic.Int64
	otel.SetErrorHandler(otel.ErrorHandlerFunc(func(err error) {
		now := time.Now()
		if due := next.Load(); now.Unix() >= due && next.CompareAndSwap(due, now.Add(time.Minute).Unix()) {
			o.Logger.Warn("could not send telemetry", "err", err)
		}
	}))

	o.Tracer = o.tp.Tracer("adp-proxy")
	return nil
}

// noopSpanExporter discards spans. Used as the trace fallback so an unconfigured
// proxy emits nothing to stdout (the OTLP collector path still applies when set).
type noopSpanExporter struct{}

func (noopSpanExporter) ExportSpans(context.Context, []sdktrace.ReadOnlySpan) error { return nil }
func (noopSpanExporter) Shutdown(context.Context) error                             { return nil }

func (o *Obs) initMetrics(ctx context.Context, res *resource.Resource) error {
	// To a collector when OTEL_METRICS_EXPORTER is set; otherwise a manual reader we never
	// collect from, so metrics are recorded but never exported (no stdout).
	reader, err := autoexport.NewMetricReader(ctx,
		autoexport.WithFallbackMetricReader(func(context.Context) (sdkmetric.Reader, error) {
			return sdkmetric.NewManualReader(), nil
		}),
	)
	if err != nil {
		return err
	}
	o.mp = sdkmetric.NewMeterProvider(
		sdkmetric.WithResource(res),
		sdkmetric.WithReader(reader),
	)
	otel.SetMeterProvider(o.mp)
	return nil
}

func (o *Obs) initInstruments() error {
	m := o.mp.Meter("adp-proxy")
	var err error
	if o.Queries, err = m.Int64Counter("adp.queries",
		metric.WithDescription("rewriter decisions, labeled by result")); err != nil {
		return err
	}
	if o.RewriteDur, err = m.Float64Histogram("adp.rewrite.duration_ms",
		metric.WithDescription("time spent parsing + rewriting a query"),
		metric.WithUnit("ms")); err != nil {
		return err
	}
	if o.UpstreamDur, err = m.Float64Histogram("adp.upstream.duration_ms",
		metric.WithDescription("time spent awaiting the upstream ClickHouse response"),
		metric.WithUnit("ms")); err != nil {
		return err
	}
	if o.UpstreamReadRows, err = m.Int64Histogram("adp.upstream.read_rows",
		metric.WithDescription("rows ClickHouse scanned to answer the query")); err != nil {
		return err
	}
	if o.UpstreamReadBytes, err = m.Int64Histogram("adp.upstream.read_bytes",
		metric.WithDescription("bytes ClickHouse scanned to answer the query"),
		metric.WithUnit("By")); err != nil {
		return err
	}
	if o.UpstreamResultRows, err = m.Int64Histogram("adp.upstream.result_rows",
		metric.WithDescription("rows ClickHouse returned in the result set")); err != nil {
		return err
	}
	if o.UpstreamServerDur, err = m.Float64Histogram("adp.upstream.server_ms",
		metric.WithDescription("ClickHouse server-side elapsed time for the query"),
		metric.WithUnit("ms")); err != nil {
		return err
	}
	if o.RequestDur, err = m.Float64Histogram("adp.request.duration_ms",
		metric.WithDescription("total proxy request duration end to end"),
		metric.WithUnit("ms")); err != nil {
		return err
	}
	return nil
}

// Noop returns an Obs that discards logs and records no telemetry. Useful in
// tests and as a safe zero value when full Init isn't warranted.
func Noop() *Obs {
	return &Obs{Logger: slog.New(slog.NewTextHandler(io.Discard, nil))}
}

// CountQuery records one rewriter decision under its result label.
func (o *Obs) CountQuery(ctx context.Context, result string) {
	if o.Queries == nil {
		return
	}
	o.Queries.Add(ctx, 1, metric.WithAttributes(attribute.String("result", result)))
}

// UpstreamStats carries the per-request figures pulled from ClickHouse's
// X-ClickHouse-Summary plus the proxy's own total timing. HasSummary is false
// when ClickHouse sent no summary (then only TotalMs is meaningful).
type UpstreamStats struct {
	ReadRows, ReadBytes, ResultRows int64
	ServerMs, TotalMs               float64
	HasSummary                      bool
}

// RecordUpstream records the headline histograms for one upstream exchange,
// labeled by outcome. The request duration is always recorded; the ClickHouse
// figures only when a summary was present. No-ops when instruments are nil
// (Noop()).
func (o *Obs) RecordUpstream(ctx context.Context, outcome string, s UpstreamStats) {
	attrs := metric.WithAttributes(attribute.String("outcome", outcome))
	if o.RequestDur != nil {
		o.RequestDur.Record(ctx, s.TotalMs, attrs)
	}
	if !s.HasSummary {
		return
	}
	if o.UpstreamReadRows != nil {
		o.UpstreamReadRows.Record(ctx, s.ReadRows, attrs)
	}
	if o.UpstreamReadBytes != nil {
		o.UpstreamReadBytes.Record(ctx, s.ReadBytes, attrs)
	}
	if o.UpstreamResultRows != nil {
		o.UpstreamResultRows.Record(ctx, s.ResultRows, attrs)
	}
	if o.UpstreamServerDur != nil {
		o.UpstreamServerDur.Record(ctx, s.ServerMs, attrs)
	}
}

// Shutdown flushes Sentry and the OTel providers. Best-effort; errors are logged.
func (o *Obs) Shutdown(ctx context.Context) {
	if o.tp != nil {
		if err := o.tp.Shutdown(ctx); err != nil {
			o.Logger.Error("tracer provider shutdown", "err", err)
		}
	}
	if o.mp != nil {
		if err := o.mp.Shutdown(ctx); err != nil {
			o.Logger.Error("meter provider shutdown", "err", err)
		}
	}
	if o.SentryEnabled {
		if ok := sentry.Flush(2 * time.Second); !ok {
			o.Logger.Warn("sentry flush incomplete; some events may be dropped")
		} else {
			o.Logger.Debug("sentry flushed")
		}
	}
}

func initSentry(cfg *config.Config) bool {
	if cfg.Sentry.DSN == "" {
		return false
	}
	rate := cfg.Sentry.TracesSampleRate
	if v := os.Getenv("SENTRY_TRACES_SAMPLE_RATE"); v != "" {
		if f, err := strconv.ParseFloat(v, 64); err == nil {
			rate = f
		}
	}
	err := sentry.Init(sentry.ClientOptions{
		Dsn:              cfg.Sentry.DSN,
		Environment:      cfg.Sentry.Environment,
		Release:          cfg.Sentry.Release,
		EnableTracing:    true,
		TracesSampleRate: rate,
		// Link captured errors to the active OTel trace. Spans themselves leave
		// via the standard OTel exporter, not an in-process Sentry bridge.
		Integrations: func(ins []sentry.Integration) []sentry.Integration {
			return append(ins, sentryotel.NewOtelIntegration())
		},
	})
	if err != nil {
		slog.Error("sentry init failed; continuing without it", "err", err)
		return false
	}
	return true
}

// newLogger writes JSON lines to stdout, which systemd keeps in its journal.
func newLogger(cfg config.Logging) *slog.Logger {
	return slog.New(logHandler{slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: parseLevel(cfg.Level)})})
}

// logHandler adds the trace ID to each line, to find the trace of a slow question.
type logHandler struct{ slog.Handler }

func (h logHandler) Handle(ctx context.Context, r slog.Record) error {
	if span := trace.SpanContextFromContext(ctx); span.IsSampled() {
		r.AddAttrs(slog.String("trace_id", span.TraceID().String()))
	}
	return h.Handler.Handle(ctx, r)
}

func (h logHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	return logHandler{h.Handler.WithAttrs(attrs)}
}

func (h logHandler) WithGroup(name string) slog.Handler { return logHandler{h.Handler.WithGroup(name)} }

func parseLevel(s string) slog.Level {
	switch s {
	case "debug":
		return slog.LevelDebug
	case "warn":
		return slog.LevelWarn
	case "error":
		return slog.LevelError
	default:
		return slog.LevelInfo
	}
}
