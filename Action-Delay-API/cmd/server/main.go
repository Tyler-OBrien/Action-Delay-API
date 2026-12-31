// The REST API of Action-Delay-API: the numbers behind the website, live updates while a run is
// going on, and the addresses through which other programs add results.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/exaring/otelpgx"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/labstack/echo/v5"
	"github.com/nats-io/nats.go"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/collectors"
	"github.com/prometheus/client_golang/prometheus/promhttp"
	"golang.org/x/sync/errgroup"

	"action-delay-api/internal/api"
	"action-delay-api/internal/clickhouse"
	"action-delay-api/internal/config"
	"action-delay-api/internal/connstr"
	"action-delay-api/internal/db"
	"action-delay-api/internal/ingest"
	"action-delay-api/internal/live"
	"action-delay-api/internal/names"
	"action-delay-api/internal/ready"
	"action-delay-api/internal/roster"
	"action-delay-api/internal/signalr"
	"action-delay-api/internal/state"
	"action-delay-api/internal/telemetry"
)

func main() {
	path := flag.String("config", "appsettings.json", "settings file")
	// So that two versions can run next to each other with one settings file.
	address := flag.String("address", "", "listen here instead of at the settings file's Http address")
	metricsAddress := flag.String("metrics-address", "", "the same for the metrics")
	flag.Parse()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, *path, *address, *metricsAddress); err != nil {
		slog.Error("Stopped", "error", err)
		os.Exit(1)
	}
}

func run(ctx context.Context, path, address, metricsAddress string) error {
	settings, err := config.Load(path)
	if err != nil {
		return fmt.Errorf("settings: %w", err)
	}
	if address == "" {
		if address, err = settings.Kestrel.Endpoints.HTTP.Address(); err != nil {
			return err
		}
	}
	if metricsAddress == "" {
		if metricsAddress, err = settings.Kestrel.Endpoints.HTTPPrometheus.Address(); err != nil {
			return err
		}
	}
	flush, err := telemetry.Setup(ctx, settings.Base.SentryDSN, settings.Base.TracesURL)
	if err != nil {
		return err
	}
	defer flush()

	pool, err := connectPostgres(ctx, settings.Base.PostgresConnectionString)
	if err != nil {
		return fmt.Errorf("postgres: %w", err)
	}
	defer pool.Close()
	clickhouseSettings, err := connstr.ParseClickHouse(settings.Base.ClickhouseConnectionString)
	if err != nil {
		return fmt.Errorf("clickhouse: %w", err)
	}

	queries, ch := db.New(pool), clickhouse.New(clickhouseSettings)
	known := names.New(queries)
	if err := known.Refresh(ctx); err != nil {
		slog.Error("Could not read the job and location names, trying again soon", "error", err)
	}
	metrics := prometheus.NewRegistry()
	metrics.MustRegister(collectors.NewGoCollector(), collectors.NewProcessCollector(collectors.ProcessCollectorOpts{}))
	version := prometheus.NewGauge(prometheus.GaugeOpts{Name: "adp_api_build_info", Help: "The running version.", ConstLabels: prometheus.Labels{"version": telemetry.Version}})
	version.Set(1)
	metrics.MustRegister(version)
	places := live.NewPlaces()
	hub, oldHub := live.NewHub(known, places, metrics), signalr.NewHub(known, places, metrics)
	health := roster.New(settings.Base.LocationRosterURLs)

	metrics.MustRegister(state.Collector{DB: queries, Health: health})

	var rowsOut *nats.Conn
	if settings.Base.SendClickhouseResultsToNATS || settings.Base.ClickhouseOnlyThroughNATS {
		if rowsOut, err = connectNATS(settings.Base); err != nil {
			return fmt.Errorf("nats: %w", err)
		}
		defer rowsOut.Close()
	}
	writer, err := ingest.NewWriter(queries, ch, known, rowsOut, settings.Base.ClickhouseOnlyThroughNATS)
	if err != nil {
		return err
	}
	server := &api.Server{DB: queries, ClickHouse: ch, Names: known, Roster: health, Hub: hub, OldHub: oldHub, Writer: writer, APIKey: settings.Base.ExternalJobAPIKey, ArrivalsKey: settings.Base.ArrivalsAPIKey}

	metricsPage := http.NewServeMux()
	metricsPage.Handle("GET /metrics", promhttp.HandlerFor(metrics, promhttp.HandlerOpts{}))

	group, ctx := errgroup.WithContext(ctx)
	group.Go(func() error { known.Run(ctx); return nil })
	group.Go(func() error { health.Run(ctx); return nil })
	group.Go(func() error { return hub.Feed(ctx, settings.Base.NATSConnectionURLsForEvents, oldHub) })
	group.Go(func() error { <-ctx.Done(); hub.Close(); oldHub.Close(); return nil })
	group.Go(func() error { return serve(ctx, address, server.Handler(metrics)) })
	group.Go(func() error { return serve(ctx, metricsAddress, metricsPage) })
	group.Go(func() error { tellReady(ctx, address); return nil })
	slog.Info("Started", "version", telemetry.Version, "address", address)
	return group.Wait()
}

// tellReady reports that the API is ready once it answers a request that needs Postgres.
func tellReady(ctx context.Context, address string) {
	client := &http.Client{Timeout: 5 * time.Second}
	for ctx.Err() == nil {
		if answer, err := client.Get("http://" + address + "/v2/jobs"); err == nil {
			answer.Body.Close()
			if answer.StatusCode == http.StatusOK {
				if err := ready.Tell(); err != nil {
					slog.Error("Could not report that the API is ready", "error", err)
				}
				return
			}
		}
		select {
		case <-ctx.Done():
		case <-time.After(250 * time.Millisecond):
		}
	}
}

// serve answers requests until ctx ends, and then finishes those it has.
func serve(ctx context.Context, address string, handler http.Handler) error {
	start := echo.StartConfig{
		Address: address, HideBanner: true, HidePort: true, GracefulTimeout: 10 * time.Second,
		BeforeServeFunc: func(server *http.Server) error {
			server.ReadHeaderTimeout = 10 * time.Second
			server.IdleTimeout = 2 * time.Minute // longer than the web server in front keeps its connections
			return nil
		},
	}
	if err := start.Start(ctx, handler); err != nil && !errors.Is(err, http.ErrServerClosed) {
		return fmt.Errorf("%s: %w", address, err)
	}
	return nil
}

// connectPostgres prepares the connections. They are made when they are needed, so the API
// starts when Postgres is down.
func connectPostgres(ctx context.Context, text string) (*pgxpool.Pool, error) {
	parsed, err := connstr.ParsePostgres(text)
	if err != nil {
		return nil, err
	}
	settings, err := pgxpool.ParseConfig(parsed.DSN())
	if err != nil {
		return nil, errors.New("the connection string can't be used") // pgx would repeat the password
	}
	settings.MaxConns = 20
	settings.MinIdleConns = 2 // so that a visitor rarely waits for a new one
	settings.ConnConfig.ConnectTimeout = 5 * time.Second
	settings.ConnConfig.RuntimeParams["application_name"] = telemetry.Service
	settings.ConnConfig.Tracer = otelpgx.NewTracer(otelpgx.WithSpanNameFunc(queryName), otelpgx.WithDisableQuerySpanNamePrefix(), otelpgx.WithDisableAcquireTracer())
	return pgxpool.NewWithConfig(ctx, settings)
}

// queryName names a query in the traces after the comment sqlc puts in front of it.
func queryName(sql string) string {
	name, _, _ := strings.Cut(strings.TrimPrefix(sql, "-- name: "), " ")
	return "postgres " + name
}

func connectNATS(settings config.Base) (*nats.Conn, error) {
	server := settings.NATSConnectionURLClickhouse
	if server == "" {
		server = settings.NATSConnectionURL
	}
	return nats.Connect(server, nats.Name(telemetry.Service+"-rows"),
		nats.RetryOnFailedConnect(true), nats.MaxReconnects(-1), nats.ReconnectWait(5*time.Second))
}
