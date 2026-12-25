// Command http-request-every-second sends one HTTP request a second to a Cloudflare Worker and to
// a Bunny pull zone, so that there is always recent traffic for the jobs that look for it. The URLs
// are in targets.json. See internal/everysecond.
package main

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"syscall"

	"action-delay-services/internal/buildinfo"
	"action-delay-services/internal/config"
	"action-delay-services/internal/everysecond"
	"action-delay-services/internal/telemetry"
)

type settings struct {
	Targets []everysecond.Target
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "http-request-every-second:", err)
		os.Exit(1)
	}
}

func run(args []string) error {
	flags := flag.NewFlagSet("http-request-every-second", flag.ContinueOnError)
	showVersion := flags.Bool("version", false, "print the version and exit")
	configPath := flags.String("config", "targets.json", "settings file")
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
	if len(cfg.Targets) == 0 {
		return errors.New("no Targets in " + *configPath)
	}
	// The .NET service had no Sentry, so there is none here either.
	logger, flush, err := telemetry.Setup("http-request-every-second", "")
	if err != nil {
		return err
	}
	defer flush()

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	logger.Info("Starting", "version", buildinfo.Version, "go", buildinfo.GoVersion(), "targets", len(cfg.Targets))
	everysecond.New(logger, cfg.Targets).Run(ctx)
	logger.Info("Stopped")
	return nil
}
