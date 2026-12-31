package main

import (
	"action-delay-api-worker/metrics"
	"context"
	_ "embed"
	"flag"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"sync"
	"syscall"
	"time"

	"action-delay-api-worker/config"
	"action-delay-api-worker/server"
	"action-delay-api-worker/services"
	"action-delay-api-worker/worker"
)

//go:embed customdict.zstd
var embeddedZstdDict []byte

func main() {
	configPath := flag.String("config", "appsettings.json", "path to config file")
	flag.Parse()

	// Setup logger
	logger := slog.New(slog.NewTextHandler(os.Stdout, nil))

	// Load config
	cfg, err := config.Load(*configPath)
	if err != nil {
		logger.Error("failed to load config", "error", err)
		os.Exit(1)
	}

	// Validate config
	if err := cfg.Validate(); err != nil {
		logger.Error("invalid config", "error", err)
		os.Exit(1)
	}

	if err := services.SetAllowedPrivateTargets(cfg.AllowedPrivateTargets); err != nil {
		logger.Error("invalid config", "error", err)
		os.Exit(1)
	}
	if err := services.SetDNSResolvers(cfg.DNSResolvers); err != nil {
		logger.Error("invalid config", "error", err)
		os.Exit(1)
	}
	if cfg.HasHTTPEndpoints() && cfg.HttpRequestSecret == "example-secret" {
		logger.Warn("HttpRequestSecret is the sample value; anyone who knows it can send requests through /http, /DNS and /ICMP")
	}

	metrics.SetBuildInfo(services.WorkerVersion, cfg.Location)
	if cfg.MetricsListenAddr != "" {
		go func() {
			srv := &http.Server{Addr: cfg.MetricsListenAddr, Handler: metricsMux(), ReadHeaderTimeout: 10 * time.Second}
			// A Tailscale listen address may not exist yet at boot, so keep retrying the bind
			ln, err := net.Listen("tcp", cfg.MetricsListenAddr)
			for err != nil {
				logger.Warn("waiting to bind metrics address", "addr", cfg.MetricsListenAddr, "error", err)
				time.Sleep(5 * time.Second)
				ln, err = net.Listen("tcp", cfg.MetricsListenAddr)
			}
			logger.Info("serving metrics", "addr", cfg.MetricsListenAddr)
			if err := srv.Serve(ln); err != nil {
				logger.Error("metrics server stopped", "error", err)
			}
		}()
	}

	logger.Info("starting worker",
		"location", cfg.Location,
		"nats_urls", len(cfg.NATSConnectionURLs),
		"endpoints", len(cfg.Endpoints))

	logger.Info("IPv6 availability probe", "ipv6_available", services.IsIPv6Available())

	// Create context with cancellation
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// Handle signals
	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
	go func() {
		<-sigCh
		logger.Info("shutting down...")
		cancel()
	}()

	// Create worker
	w := worker.NewWithDict(cfg, logger, embeddedZstdDict)

	// SIGUSR1 announces a planned restart of the machine: podman kill --signal USR1 adp-worker
	leaving := make(chan os.Signal, 1)
	signal.Notify(leaving, syscall.SIGUSR1)
	go func() {
		for range leaving {
			w.Leaving()
		}
	}()

	var wg sync.WaitGroup

	// Start NATS worker in background
	wg.Add(1)
	go func() {
		defer wg.Done()
		if err := w.Run(ctx); err != nil {
			logger.Error("worker error", "error", err)
		}
	}()

	// Start HTTP server only if endpoints are configured
	if cfg.HasHTTPEndpoints() {
		wg.Add(1)
		go func() {
			defer wg.Done()
			srv := server.New(cfg, logger, w)
			if err := srv.Run(ctx); err != nil {
				logger.Error("server error", "error", err)
			}
		}()
	} else {
		logger.Info("no Kestrel endpoints configured, HTTP server disabled")
	}

	wg.Wait()
}

func metricsMux() *http.ServeMux {
	mux := http.NewServeMux()
	mux.Handle("/metrics", metrics.Handler())
	return mux
}
