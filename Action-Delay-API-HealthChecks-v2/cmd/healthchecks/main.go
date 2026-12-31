// Command healthchecks probes every configured edge location per address family and serves
// the resulting roster on loopback for Action-Delay-API-Core to consume.
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	sentry "github.com/getsentry/sentry-go"
	sentryslog "github.com/getsentry/sentry-go/slog"

	"action-delay-api-healthchecks/v2/internal/alert"
	"action-delay-api-healthchecks/v2/internal/config"
	"action-delay-api-healthchecks/v2/internal/edge"
	"action-delay-api-healthchecks/v2/internal/probe"
	"action-delay-api-healthchecks/v2/internal/roster"
	"action-delay-api-healthchecks/v2/internal/server"
)

const serviceName = "action-delay-api-healthchecks"

func main() {
	jsonHandler := slog.NewJSONHandler(os.Stderr, nil)
	log := slog.New(jsonHandler)
	slog.SetDefault(log)

	// os.Exit skips deferred functions, so a startup failure would never reach Sentry
	// without flushing here - and "port 5199 already in use" is the likeliest one.
	fatal := func(msg string, args ...any) {
		log.Error(msg, args...)
		sentry.Flush(2 * time.Second)
		os.Exit(1)
	}

	cfg, err := config.Load()
	if err != nil {
		fatal("failed to load config", "err", err)
	}

	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()

	// Initialise Sentry before wiring the slog handler so startup failures are captured too.
	if !cfg.Sentry.Disabled && cfg.Sentry.DSN != "" {
		if err := sentry.Init(sentry.ClientOptions{
			Dsn:            cfg.Sentry.DSN,
			SendDefaultPII: true,
			EnableLogs:     true,
		}); err != nil {
			log.Error("sentry init failed (non-fatal)", "err", err)
		} else {
			defer sentry.Flush(2 * time.Second)
			sentry.ConfigureScope(func(scope *sentry.Scope) {
				scope.SetTag("location", producerName(cfg))
			})

			sentryHandler := sentryslog.Option{
				EventLevel: []slog.Level{slog.LevelError},
				LogLevel:   []slog.Level{slog.LevelInfo, slog.LevelWarn, slog.LevelError},
				AddSource:  true,
			}.NewSentryHandler(ctx)
			log = slog.New(newMultiHandler(jsonHandler, sentryHandler))
			slog.SetDefault(log)
		}
	}

	log.Info("starting", "service", serviceName, "producer", producerName(cfg), "locations", len(cfg.Locations))

	if cfg.LocationName == "" {
		// Not fatal - the roster is still correct. But every alert this host raises will be
		// unattributable, and the fleet-level ones read as "BROKEN OPEN on " with a hole in them.
		log.Warn("location_name is not set; alerts from this host will not identify it",
			"hint", "set LOCATION_NAME in the environment or location_name in config.yaml")
	}

	natsClient, err := edge.NewClient(cfg.NATS, log.With("component", "edge"))
	if err != nil {
		fatal("failed to start the NATS client", "err", err)
	}
	defer natsClient.Close()

	// Serve the configured roster until the first cycle finishes. Warming reads as unhealthy
	// on /internal/health, so a supervisor can tell "not measured yet" from "measured".
	store := roster.NewStore(roster.BuildFromConfig(cfg, time.Now(), roster.StatusWarming,
		"The first probe cycle has not run yet."))

	httpServer, listener, err := server.New(store, &cfg.Roster, log.With("component", "server"))
	if err != nil {
		fatal("failed to bind the roster endpoint", "err", err)
	}

	go func() {
		if err := httpServer.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Error("roster endpoint failed", "err", err)
			cancel()
		}
	}()

	cycle := &cycler{
		cfg:       cfg,
		prober:    probe.NewRunner(natsClient, &cfg.Roster, log.With("component", "probe")),
		evaluator: roster.NewEvaluator(cfg, time.Now),
		store:     store,
		stateFile: roster.NewStateFile(
			cfg.Roster.ResolvedStatePath(),
			time.Duration(cfg.Roster.StateMaxAgeMinutes)*time.Minute,
			log.With("component", "state"),
		),
		alerter: alert.New(alert.NewSlack(), cfg, log.With("component", "alert")),
		nats:    natsClient,
		state:   roster.NewState(),
		workers: make(chan edge.WorkerState, 256),
		log:     log.With("component", "cycle"),
	}

	if err := natsClient.OnWorkerState(func(message edge.WorkerState) {
		select {
		case cycle.workers <- message:
		default: // only when far more arrive than there are workers
			log.Warn("dropped a worker's message", "location", message.Location)
		}
	}); err != nil {
		fatal("failed to listen for the workers' messages", "err", err)
	}

	done := make(chan struct{})
	go func() {
		defer close(done)
		cycle.run(ctx)
	}()

	<-ctx.Done()
	log.Info("shutting down")

	shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer shutdownCancel()
	if err := httpServer.Shutdown(shutdownCtx); err != nil {
		log.Error("graceful shutdown failed", "err", err)
	}
	<-done
}

func producerName(cfg *config.Config) string {
	if cfg.LocationName == "" {
		return "unknown"
	}
	return cfg.LocationName
}

// multiHandler fans slog records out to multiple handlers.
type multiHandler struct{ handlers []slog.Handler }

func newMultiHandler(handlers ...slog.Handler) slog.Handler {
	return &multiHandler{handlers: handlers}
}

func (m *multiHandler) Enabled(ctx context.Context, level slog.Level) bool {
	for _, h := range m.handlers {
		if h.Enabled(ctx, level) {
			return true
		}
	}
	return false
}

func (m *multiHandler) Handle(ctx context.Context, r slog.Record) error {
	for _, h := range m.handlers {
		if h.Enabled(ctx, r.Level) {
			_ = h.Handle(ctx, r.Clone())
		}
	}
	return nil
}

func (m *multiHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	next := make([]slog.Handler, len(m.handlers))
	for i, h := range m.handlers {
		next[i] = h.WithAttrs(attrs)
	}
	return &multiHandler{handlers: next}
}

func (m *multiHandler) WithGroup(name string) slog.Handler {
	next := make([]slog.Handler, len(m.handlers))
	for i, h := range m.handlers {
		next[i] = h.WithGroup(name)
	}
	return &multiHandler{handlers: next}
}
