// Command looking-glass is the public probe site, https://probe.chaika.me: HTTP, DNS and ping
// checks from our locations, for anyone, within fixed limits. See internal/lookingglass.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/nats-io/nats.go"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/collectors"
	"github.com/prometheus/client_golang/prometheus/promhttp"

	"action-delay-services/internal/buildinfo"
	"action-delay-services/internal/config"
	"action-delay-services/internal/lookingglass"
	"action-delay-services/internal/telemetry"
)

type settings struct {
	Enabled           bool // false refuses every check but keeps the pages up
	GraphQL           bool
	NATSConnectionURL string
	LocationsURL      string
	RosterURL         string
	PublicURL         string
	Contact           string
	OnlyLocations     []string
	BlockedDomains    []string
	BlockedTargets    []string
	SentryDSN         string `json:"SENTRY_DSN"`
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "looking-glass:", err)
		os.Exit(1)
	}
}

func run(args []string) error {
	flags := flag.NewFlagSet("looking-glass", flag.ContinueOnError)
	showVersion := flags.Bool("version", false, "print the version and exit")
	configPath := flags.String("config", "looking-glass.json", "settings file")
	listen := flags.String("listen", "127.0.0.1:7590", "address to serve the site on")
	metricsAddress := flags.String("metrics", "", "address to serve Prometheus metrics on at /metrics, such as :9482; empty for none")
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
	for name, value := range map[string]string{"NATSConnectionURL": cfg.NATSConnectionURL, "LocationsURL": cfg.LocationsURL,
		"RosterURL": cfg.RosterURL, "PublicURL": cfg.PublicURL, "Contact": cfg.Contact} {
		if value == "" {
			return fmt.Errorf("%s must be set in %s", name, *configPath)
		}
	}
	logger, flush, err := telemetry.Setup("looking-glass", cfg.SentryDSN)
	if err != nil {
		return err
	}
	defer flush()
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	connection, err := nats.Connect(cfg.NATSConnectionURL, nats.Name("looking-glass"), nats.MaxReconnects(-1), nats.RetryOnFailedConnect(true),
		nats.DisconnectErrHandler(func(_ *nats.Conn, err error) {
			if err != nil {
				logger.Warn("NATS disconnected", "error", err.Error())
			}
		}),
		nats.ReconnectHandler(func(*nats.Conn) { logger.Info("NATS reconnected") }))
	if err != nil {
		return fmt.Errorf("nats: %w", err)
	}
	defer connection.Close()

	registry := prometheus.NewRegistry()
	registry.MustRegister(collectors.NewGoCollector(), collectors.NewProcessCollector(collectors.ProcessCollectorOpts{}))
	site, err := lookingglass.New(lookingglass.Options{
		Asker: lookingglass.NATS{Conn: connection}, LocationsURL: cfg.LocationsURL, RosterURL: cfg.RosterURL, Only: cfg.OnlyLocations,
		BlockedDomains: cfg.BlockedDomains, BlockedTargets: cfg.BlockedTargets, PublicURL: cfg.PublicURL, Contact: cfg.Contact,
		Off: !cfg.Enabled, GraphQL: cfg.GraphQL, Logger: logger, Metrics: registry,
	})
	if err != nil {
		return err
	}
	go site.Fleet.Run(ctx)
	go site.Sweep(ctx)

	failed := make(chan error, 2)
	serve := func(address string, handler http.Handler) *http.Server {
		server := &http.Server{Addr: address, Handler: handler}
		lookingglass.ServerTimeouts(server)
		go func() {
			if err := server.ListenAndServe(); !errors.Is(err, http.ErrServerClosed) {
				failed <- err
			}
		}()
		return server
	}
	server := serve(*listen, site.Handler)
	if *metricsAddress != "" {
		mux := http.NewServeMux()
		mux.Handle("/metrics", promhttp.HandlerFor(registry, promhttp.HandlerOpts{}))
		defer serve(*metricsAddress, mux).Close()
	}
	logger.Info("Starting", "version", buildinfo.Version, "go", buildinfo.GoVersion(), "listen", *listen, "enabled", cfg.Enabled, "graphql", cfg.GraphQL)
	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
	}
	// Let the runs that are being waited for finish
	closing, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	_ = server.Shutdown(closing)
	logger.Info("Stopped")
	return nil
}
