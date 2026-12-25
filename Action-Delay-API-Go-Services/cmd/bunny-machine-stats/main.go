// Command bunny-machine-stats works out which provider hosts each Bunny CDN region and sends the
// result to the worker that keeps the region table. It is run by cron and reads the .NET tool's
// Config.json from the working directory. See internal/bunnystats.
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
	"action-delay-services/internal/bunnystats"
	"action-delay-services/internal/config"
	"action-delay-services/internal/telemetry"
)

type settings struct {
	IPInfoAPIKey             string `json:"IPInfoApiKey"`
	UpdateProviderNameAPIKey string `json:"UpdateProviderNameApiKey"`
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "bunny-machine-stats:", err)
		os.Exit(1)
	}
}

func run(args []string) error {
	flags := flag.NewFlagSet("bunny-machine-stats", flag.ContinueOnError)
	showVersion := flags.Bool("version", false, "print the version and exit")
	configPath := flags.String("config", "Config.json", "settings file")
	dryRun := flags.Bool("dry-run", false, "do everything but send the result")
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
	if cfg.IPInfoAPIKey == "" || (cfg.UpdateProviderNameAPIKey == "" && !*dryRun) {
		return errors.New("IPInfoApiKey and UpdateProviderNameApiKey must be set in " + *configPath)
	}
	logger, flush, err := telemetry.Setup("bunny-machine-stats", "")
	if err != nil {
		return err
	}
	defer flush()

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	logger.Info("Starting", "version", buildinfo.Version, "go", buildinfo.GoVersion(), "dry_run", *dryRun)
	runner := bunnystats.New(logger, cfg.IPInfoAPIKey, cfg.UpdateProviderNameAPIKey)
	runner.DryRun = *dryRun
	return runner.Run(ctx)
}
