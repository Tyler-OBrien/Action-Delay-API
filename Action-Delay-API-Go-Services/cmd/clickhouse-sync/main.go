// Command clickhouse-sync inserts the rows Core and the REST API publish on NATS into this host's
// ClickHouse. It reads appsettings.json from the working directory. See internal/chsync.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"

	"github.com/nats-io/nats.go"
	"github.com/nats-io/nats.go/jetstream"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/collectors"
	"github.com/prometheus/client_golang/prometheus/promhttp"

	"action-delay-services/internal/buildinfo"
	"action-delay-services/internal/chhttp"
	"action-delay-services/internal/chsync"
	"action-delay-services/internal/config"
	"action-delay-services/internal/connstr"
	"action-delay-services/internal/telemetry"
)

// settings is the part of appsettings.json that is used.
type settings struct {
	Base struct {
		RunnerName string
		SentryDSN  string `json:"SENTRY_DSN"`
		// Every NATS server to read from. NATSConnectionURL is one more, from when there was only one.
		NATSConnectionURLs []string
		NATSConnectionURL  string
		// For a host whose ClickHouse some programs also write to directly: only insert the rows
		// that were sent nowhere else.
		OnlyStreamOnlyRows         bool
		ClickhouseConnectionString string
		TablesToSync               []string
	}
}

// server is one NATS server, by its host and port.
type server struct {
	name       string
	connection *nats.Conn
	stream     jetstream.JetStream
}

func connect(logger *slog.Logger, address, runner string, retry bool) (server, error) {
	parsed, err := url.Parse(address)
	if err != nil || parsed.Hostname() == "" {
		return server{}, errors.New("a NATS address is not a URL such as nats://host:4222") // it may hold a password
	}
	name := parsed.Host
	logger = logger.With("nats", name)
	connection, err := nats.Connect(address,
		nats.Name("clickhouse-sync-"+runner),
		nats.Timeout(60*time.Second),
		nats.MaxReconnects(-1),
		nats.RetryOnFailedConnect(retry),
		nats.DisconnectErrHandler(func(_ *nats.Conn, err error) {
			if err != nil {
				logger.Warn("NATS disconnected", "error", err.Error())
			}
		}),
		nats.ReconnectHandler(func(*nats.Conn) { logger.Info("NATS reconnected") }),
	)
	if err != nil {
		return server{}, fmt.Errorf("nats %s: %w", name, err)
	}
	stream, err := jetstream.New(connection)
	if err != nil {
		connection.Close()
		return server{}, err
	}
	return server{name, connection, stream}, nil
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "clickhouse-sync:", err)
		os.Exit(1)
	}
}

func run(args []string) error {
	flags := flag.NewFlagSet("clickhouse-sync", flag.ContinueOnError)
	showVersion := flags.Bool("version", false, "print the version and exit")
	configPath := flags.String("config", "appsettings.json", "settings file")
	metricsAddress := flags.String("metrics", "", "address to serve Prometheus metrics on at /metrics, such as :9469; empty for none")
	check := flags.Bool("check", false, "look up every stream, consumer and table, print what is found, and exit without reading a message or creating anything")
	if err := flags.Parse(args); err != nil {
		return err
	}
	if *showVersion {
		fmt.Println(buildinfo.Version)
		return nil
	}
	var cfg settings
	if err := config.Load(*configPath, &cfg); err != nil {
		return err
	}
	base := cfg.Base
	addresses := base.NATSConnectionURLs
	if base.NATSConnectionURL != "" {
		addresses = append(addresses, base.NATSConnectionURL)
	}
	switch {
	case len(addresses) == 0:
		return errors.New("Base.NATSConnectionURLs must be set in " + *configPath)
	case base.RunnerName == "":
		return errors.New("Base.RunnerName must be set in " + *configPath)
	case len(base.TablesToSync) == 0:
		return errors.New("Base.TablesToSync must list at least one table in " + *configPath)
	}
	for _, table := range base.TablesToSync {
		if !chsync.ValidTable(table) {
			return fmt.Errorf("Base.TablesToSync: %q is not a valid table name", table)
		}
	}
	clickHouse, err := connstr.ParseClickHouse(base.ClickhouseConnectionString)
	if err != nil {
		return err
	}
	dsn := base.SentryDSN
	if *check {
		dsn = ""
	}
	logger, flush, err := telemetry.Setup("clickhouse-sync", dsn)
	if err != nil {
		return err
	}
	defer flush()

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	var servers []server
	for _, address := range addresses {
		connected, err := connect(logger, address, base.RunnerName, !*check)
		if err != nil {
			return err
		}
		defer connected.connection.Close()
		servers = append(servers, connected)
	}
	database := chsync.ClickHouse{Client: chhttp.New(clickHouse)}

	if *check {
		return runCheck(ctx, servers, database, base.TablesToSync, base.RunnerName)
	}

	logger.Info("Starting", "version", buildinfo.Version, "go", buildinfo.GoVersion(), "runner", base.RunnerName,
		"tables", len(base.TablesToSync), "nats", len(servers), "only stream-only rows", base.OnlyStreamOnlyRows, "clickhouse", clickHouse.URL()+clickHouse.Database, "sentry", dsn != "")
	var registry *prometheus.Registry
	if *metricsAddress != "" {
		registry = prometheus.NewRegistry()
		registerProcessMetrics(registry, base.RunnerName)
		serveMetrics(ctx, logger, *metricsAddress, registry)
	}
	stored := map[string]*chsync.Memory{}
	var workers sync.WaitGroup
	for _, server := range servers {
		var metrics *chsync.Metrics
		if registry != nil {
			labelled := prometheus.WrapRegistererWith(prometheus.Labels{"runner": base.RunnerName, "nats": server.name}, registry)
			metrics = chsync.NewMetrics(labelled, base.TablesToSync)
			registerConnectionMetrics(labelled, server.connection)
		}
		for _, table := range base.TablesToSync {
			stream := &chsync.JetStreamConsumer{JetStream: server.stream, Table: table, Runner: base.RunnerName}
			var consumer chsync.Consumer = stream
			if base.OnlyStreamOnlyRows {
				consumer = chsync.StreamOnlyConsumer{Consumer: stream}
			}
			worker := chsync.NewWorker(logger.With("nats", server.name), table, consumer, database)
			stream.Buffer = worker.BatchSize
			// One memory a table: a row that was posted again can come from the other server.
			if stored[table] == nil {
				stored[table] = worker.Stored
			}
			worker.Stored = stored[table]
			worker.Metrics = metrics
			workers.Go(func() { worker.Run(ctx) })
		}
	}
	workers.Wait()
	for _, server := range servers {
		_ = server.connection.FlushTimeout(5 * time.Second) // the last acknowledgements
	}
	logger.Info("Stopped")
	return nil
}

// registerProcessMetrics adds the build, and Go's and the process's own numbers.
func registerProcessMetrics(registry *prometheus.Registry, runner string) {
	build := prometheus.NewGauge(prometheus.GaugeOpts{Name: "clickhouse_sync_build_info", Help: "Always 1; the labels say what is running.",
		ConstLabels: prometheus.Labels{"runner": runner, "version": buildinfo.Version, "goversion": buildinfo.GoVersion()}})
	build.Set(1)
	registry.MustRegister(build, collectors.NewGoCollector(), collectors.NewProcessCollector(collectors.ProcessCollectorOpts{}))
}

// registerConnectionMetrics adds the connection to one NATS server.
func registerConnectionMetrics(registry prometheus.Registerer, connection *nats.Conn) {
	registry.MustRegister(
		prometheus.NewGaugeFunc(prometheus.GaugeOpts{Name: "clickhouse_sync_nats_connected", Help: "1 while connected to NATS."},
			func() float64 {
				if connection.IsConnected() {
					return 1
				}
				return 0
			}),
		prometheus.NewCounterFunc(prometheus.CounterOpts{Name: "clickhouse_sync_nats_reconnects_total", Help: "Times the NATS connection was re-established."},
			func() float64 { return float64(connection.Stats().Reconnects) }),
	)
}

// serveMetrics serves /metrics until ctx ends. Syncing matters more than its metrics: if the
// address cannot be used, that is logged and the service carries on without them.
func serveMetrics(ctx context.Context, logger *slog.Logger, address string, registry *prometheus.Registry) {
	listener, err := net.Listen("tcp", address)
	if err != nil {
		logger.Error("Metrics are not being served", "address", address, "error", err.Error())
		return
	}
	mux := http.NewServeMux()
	mux.Handle("/metrics", promhttp.HandlerFor(registry, promhttp.HandlerOpts{}))
	server := &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	go func() {
		if err := server.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
			logger.Error("Metrics server stopped", "error", err.Error())
		}
	}()
	go func() {
		<-ctx.Done()
		_ = server.Close()
	}()
	logger.Info("Serving metrics", "address", listener.Addr().String())
}

// runCheck reads nothing from the streams and creates nothing.
func runCheck(ctx context.Context, servers []server, database chsync.Database, tables []string, runner string) error {
	failed := 0
	for _, server := range servers {
		fmt.Printf("NATS %s\n", server.name)
		for _, table := range tables {
			consumer := &chsync.JetStreamConsumer{JetStream: server.stream, Table: table, Runner: runner, ReadOnly: true}
			info, err := consumer.Info(ctx)
			if err != nil {
				fmt.Printf("%-28s NATS: %v\n", table, err)
				failed++
				continue
			}
			columns, err := database.ColumnTypes(ctx, table)
			if err != nil || len(columns) == 0 {
				fmt.Printf("%-28s ClickHouse: %d columns, %v\n", table, len(columns), err)
				failed++
				continue
			}
			fmt.Printf("%-28s consumer %s: ack_wait=%s max_ack_pending=%d ack_policy=%s deliver=%s max_deliver=%d | ack_pending=%d redelivered=%d pending=%d | %d columns\n",
				table, info.Name, info.Config.AckWait, info.Config.MaxAckPending, info.Config.AckPolicy, info.Config.DeliverPolicy,
				info.Config.MaxDeliver, info.NumAckPending, info.NumRedelivered, info.NumPending, len(columns))
		}
	}
	if failed > 0 {
		return fmt.Errorf("%d of %d consumers are not ready", failed, len(tables)*len(servers))
	}
	return nil
}
