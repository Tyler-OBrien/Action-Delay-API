// Command pages-banned-domain serves the hostname check behind pages.cloudflare.chaika.me. It
// reads the .NET service's appsettings.json and Bans.txt from the working directory. See
// internal/pagesbanned.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"action-delay-services/internal/buildinfo"
	"action-delay-services/internal/config"
	"action-delay-services/internal/pagesbanned"
	"action-delay-services/internal/telemetry"
)

const defaultListen = "http://127.0.0.1:7583"

// settings is the part of the .NET appsettings.json that is still used.
type settings struct {
	Base struct {
		SentryDSN string `json:"SENTRY_DSN"`
		APIKey    string `json:"API_Key"`
		ZoneID    string `json:"ZoneId"`
	}
	Kestrel struct {
		Endpoints struct {
			HTTP struct {
				URL string `json:"Url"`
			} `json:"Http"`
		}
	}
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "pages-banned-domain:", err)
		os.Exit(1)
	}
}

func run(args []string) error {
	flags := flag.NewFlagSet("pages-banned-domain", flag.ContinueOnError)
	showVersion := flags.Bool("version", false, "print the version and exit")
	configPath := flags.String("config", "appsettings.json", "settings file")
	bansPath := flags.String("bans", "Bans.txt", "soft ban list, one registrable domain a line")
	listen := flags.String("listen", "", "listen on this address instead of the one in the settings file, e.g. 127.0.0.1:7584")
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
	if cfg.Base.APIKey == "" || cfg.Base.ZoneID == "" {
		return errors.New("Base.API_Key and Base.ZoneId must be set in " + *configPath)
	}
	if cfg.Kestrel.Endpoints.HTTP.URL == "" {
		cfg.Kestrel.Endpoints.HTTP.URL = defaultListen
	}
	addr, err := pagesbanned.ListenAddr(cfg.Kestrel.Endpoints.HTTP.URL)
	if err != nil {
		return err
	}
	if *listen != "" {
		addr = *listen
	}
	bans, err := pagesbanned.LoadBans(*bansPath)
	if err != nil {
		return err
	}
	logger, flush, err := telemetry.Setup("pages-banned-domain", cfg.Base.SentryDSN)
	if err != nil {
		return err
	}
	defer flush()

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	listener, err := net.Listen("tcp", addr)
	if err != nil {
		return err
	}
	server := &http.Server{
		Handler:           pagesbanned.NewServer(logger, bans, pagesbanned.NewCloudflare(cfg.Base.ZoneID, cfg.Base.APIKey)),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		// Requests end when the service is told to stop, so a check in progress removes its test
		// hostname and answers instead of being cut off.
		BaseContext: func(net.Listener) context.Context { return ctx },
	}
	logger.Info("Starting", "version", buildinfo.Version, "go", buildinfo.GoVersion(),
		"listen", listener.Addr().String(), "soft_bans", bans.Len(), "sentry", cfg.Base.SentryDSN != "")

	failed := make(chan error, 1)
	go func() { failed <- server.Serve(listener) }()
	select {
	case err := <-failed:
		return err
	case <-ctx.Done():
	}
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 45*time.Second)
	defer cancel()
	if err := server.Shutdown(shutdownCtx); err != nil {
		logger.Warn("Stopped with requests still running", "error", err.Error())
	}
	logger.Info("Stopped")
	return nil
}
