// Package telemetry sets up logging and error reporting the same way for every binary.
package telemetry

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"time"

	"github.com/getsentry/sentry-go"

	"action-delay-services/internal/buildinfo"
)

// LevelEnv names the environment variable that sets the log level (debug, info, warn, error).
const LevelEnv = "ADP_LOG_LEVEL"

const flushTimeout = 2 * time.Second

// Setup installs the process-wide slog logger, which writes to standard output (journald under
// systemd), and starts Sentry when dsn is not empty: warnings and errors are then sent as events.
// The returned function flushes pending events and should run before the process exits.
func Setup(service, dsn string) (*slog.Logger, func(), error) {
	level := slog.LevelInfo
	if text := os.Getenv(LevelEnv); text != "" {
		if err := level.UnmarshalText([]byte(text)); err != nil {
			return nil, nil, fmt.Errorf("%s: %w", LevelEnv, err)
		}
	}
	var handler slog.Handler = slog.NewTextHandler(os.Stdout, &slog.HandlerOptions{Level: level})
	flush := func() {}
	if dsn != "" {
		hostname, _ := os.Hostname()
		if err := sentry.Init(sentry.ClientOptions{
			Dsn:              dsn,
			ServerName:       hostname,
			Release:          buildinfo.Version,
			AttachStacktrace: true,
		}); err != nil {
			return nil, nil, fmt.Errorf("start sentry: %w", err)
		}
		sentry.ConfigureScope(func(scope *sentry.Scope) { scope.SetTag("service", service) })
		handler = fanout{handler, sentryHandler{}}
		flush = func() { sentry.Flush(flushTimeout) }
	}
	logger := slog.New(handler)
	slog.SetDefault(logger)
	return logger, flush, nil
}

// fanout writes each record to every handler that accepts its level.
type fanout []slog.Handler

func (f fanout) Enabled(ctx context.Context, level slog.Level) bool {
	for _, handler := range f {
		if handler.Enabled(ctx, level) {
			return true
		}
	}
	return false
}

func (f fanout) Handle(ctx context.Context, record slog.Record) error {
	for _, handler := range f {
		if handler.Enabled(ctx, record.Level) {
			_ = handler.Handle(ctx, record.Clone())
		}
	}
	return nil
}

func (f fanout) WithAttrs(attrs []slog.Attr) slog.Handler {
	next := make(fanout, len(f))
	for i, handler := range f {
		next[i] = handler.WithAttrs(attrs)
	}
	return next
}

func (f fanout) WithGroup(name string) slog.Handler {
	next := make(fanout, len(f))
	for i, handler := range f {
		next[i] = handler.WithGroup(name)
	}
	return next
}

// sentryHandler turns warnings and errors into Sentry events.
type sentryHandler struct{ attrs []slog.Attr }

func (sentryHandler) Enabled(_ context.Context, level slog.Level) bool {
	return level >= slog.LevelWarn
}

func (h sentryHandler) Handle(_ context.Context, record slog.Record) error {
	event := sentry.NewEvent()
	event.Message = record.Message
	event.Timestamp = record.Time
	event.Level = sentry.LevelWarning
	if record.Level >= slog.LevelError {
		event.Level = sentry.LevelError
	}
	extra := map[string]any{}
	add := func(attr slog.Attr) bool {
		value := attr.Value.Resolve().Any()
		if err, ok := value.(error); ok {
			value = err.Error()
		}
		extra[attr.Key] = value
		return true
	}
	for _, attr := range h.attrs {
		add(attr)
	}
	record.Attrs(add)
	event.Contexts = map[string]sentry.Context{"log": extra}
	sentry.CaptureEvent(event)
	return nil
}

func (h sentryHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	return sentryHandler{attrs: append(append([]slog.Attr{}, h.attrs...), attrs...)}
}

func (h sentryHandler) WithGroup(string) slog.Handler { return h }
