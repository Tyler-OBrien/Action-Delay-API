// Package telemetry sets up the logs, the error reports to Sentry and the traces. The API works
// the same when Sentry or the receiver of the traces is down.
package telemetry

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"sync/atomic"
	"time"

	"github.com/getsentry/sentry-go"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/exporters/otlp/otlptrace/otlptracehttp"
	"go.opentelemetry.io/otel/sdk/resource"
	sdktrace "go.opentelemetry.io/otel/sdk/trace"
	semconv "go.opentelemetry.io/otel/semconv/v1.45.0"
	"go.opentelemetry.io/otel/trace"
)

// Service is the name in the traces.
const Service = "action-delay-api"

// Version is in the traces, the error reports and a header of every answer.
const Version = "2.3.1"

// Setup installs the logger, and starts Sentry and the traces when their address is set. The
// returned function sends what is still waiting and should run last.
func Setup(ctx context.Context, sentryDSN, tracesURL string) (stop func(), err error) {
	var handler slog.Handler = slog.NewTextHandler(os.Stdout, nil)
	hostname, _ := os.Hostname()
	if sentryDSN != "" {
		if err := sentry.Init(sentry.ClientOptions{Dsn: sentryDSN, ServerName: hostname, Release: Version}); err != nil {
			return nil, fmt.Errorf("sentry: %w", err)
		}
	}
	slog.SetDefault(slog.New(logHandler{handler}))

	stopTraces := func(context.Context) error { return nil }
	if tracesURL != "" {
		exporter, err := otlptracehttp.New(ctx, otlptracehttp.WithEndpointURL(tracesURL+"/v1/traces"))
		if err != nil {
			return nil, fmt.Errorf("traces: %w", err)
		}
		provider := sdktrace.NewTracerProvider(sdktrace.WithBatcher(exporter), sdktrace.WithSampler(sdktrace.ParentBased(onlyRequests{})), sdktrace.WithResource(resource.NewSchemaless(
			semconv.ServiceName(Service), semconv.ServiceVersion(Version), semconv.HostName(hostname))))
		otel.SetTracerProvider(provider)
		// A receiver that is down is reported once a minute at most, not for every batch.
		var next atomic.Int64
		otel.SetErrorHandler(otel.ErrorHandlerFunc(func(err error) {
			now := time.Now()
			if due := next.Load(); now.Unix() >= due && next.CompareAndSwap(due, now.Add(time.Minute).Unix()) {
				slog.Warn("Could not send traces", "error", err)
			}
		}))
		stopTraces = provider.Shutdown
	}
	return func() {
		ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
		defer cancel()
		_ = stopTraces(ctx)
		sentry.Flush(2 * time.Second)
	}, nil
}

// onlyRequests leaves out what the API does by itself, such as reading the job names again.
type onlyRequests struct{}

func (onlyRequests) ShouldSample(span sdktrace.SamplingParameters) sdktrace.SamplingResult {
	if span.Kind == trace.SpanKindServer {
		return sdktrace.AlwaysSample().ShouldSample(span)
	}
	return sdktrace.NeverSample().ShouldSample(span)
}

func (onlyRequests) Description() string { return "onlyRequests" }

// logHandler adds the trace ID to each log line, and sends errors to Sentry.
type logHandler struct{ slog.Handler }

func (h logHandler) Handle(ctx context.Context, record slog.Record) error {
	if span := trace.SpanContextFromContext(ctx); span.IsSampled() {
		record.AddAttrs(slog.String("trace_id", span.TraceID().String()))
	}
	if record.Level >= slog.LevelError {
		report(record)
	}
	return h.Handler.Handle(ctx, record)
}

func (h logHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	return logHandler{h.Handler.WithAttrs(attrs)}
}

func (h logHandler) WithGroup(name string) slog.Handler { return logHandler{h.Handler.WithGroup(name)} }

// report sends an error to Sentry. It holds the log line and nothing about the visitor.
func report(record slog.Record) {
	event := sentry.NewEvent()
	event.Level = sentry.LevelError
	event.Message = record.Message
	event.Timestamp = record.Time
	details := sentry.Context{}
	record.Attrs(func(attr slog.Attr) bool {
		details[attr.Key] = attr.Value.String()
		if err, ok := attr.Value.Any().(error); ok {
			event.SetException(err, 5)
			event.Exception[len(event.Exception)-1].Type = record.Message
		}
		return true
	})
	event.Contexts["log"] = details
	sentry.CaptureEvent(event)
}
