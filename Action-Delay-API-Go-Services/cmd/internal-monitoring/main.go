// Command internal-monitoring posts to Slack when this core's Postgres or ClickHouse stops
// getting job runs. It reads the .NET service's appsettings.json from the working directory.
// See internal/internalmon.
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

	"action-delay-services/internal/buildinfo"
	"action-delay-services/internal/config"
	"action-delay-services/internal/connstr"
	"action-delay-services/internal/internalmon"
	"action-delay-services/internal/slack"
	"action-delay-services/internal/telemetry"
)

// settings is the part of the .NET appsettings.json that is used. The file's other keys were
// copied from Core's and never read.
type settings struct {
	Base struct {
		CoreName                   string
		PostgresConnectionString   string
		ClickhouseConnectionString string
		SlackWebhookURL            string `json:"SLACK_WEBHOOK_URL"`
	}
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "internal-monitoring:", err)
		os.Exit(1)
	}
}

func run(args []string) error {
	flags := flag.NewFlagSet("internal-monitoring", flag.ContinueOnError)
	showVersion := flags.Bool("version", false, "print the version and exit")
	configPath := flags.String("config", "appsettings.json", "settings file")
	once := flags.Bool("once", false, "run one round and exit; the exit code is 2 if a database is late or unreadable")
	dryRun := flags.Bool("dry-run", false, "log alerts instead of posting them to Slack")
	testSlack := flags.Bool("test-slack", false, "post one test message to Slack and exit")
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
	if cfg.Base.SlackWebhookURL == "" && !*dryRun {
		return errors.New("Base.SLACK_WEBHOOK_URL must be set in " + *configPath)
	}
	postgres, err := connstr.ParsePostgres(cfg.Base.PostgresConnectionString)
	if err != nil {
		return err
	}
	clickHouse, err := connstr.ParseClickHouse(cfg.Base.ClickhouseConnectionString)
	if err != nil {
		return err
	}
	// The .NET service read SENTRY_DSN and never used it. Slack is where this service reports.
	logger, flush, err := telemetry.Setup("internal-monitoring", "")
	if err != nil {
		return err
	}
	defer flush()

	var poster internalmon.Poster = slack.New(cfg.Base.SlackWebhookURL)
	if *dryRun {
		poster = logPoster{logger.Info}
	}
	monitor := internalmon.New(logger, cfg.Base.CoreName,
		internalmon.PostgresSource{DSN: postgres.DSN()},
		internalmon.ClickHouseSource{Settings: clickHouse, Client: &http.Client{Timeout: 30 * time.Second}},
		poster)

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	logger.Info("Starting", "version", buildinfo.Version, "go", buildinfo.GoVersion(), "core", cfg.Base.CoreName,
		"postgres", fmt.Sprintf("%s:%d/%s", postgres.Host, postgres.Port, postgres.Database),
		"clickhouse", clickHouse.URL()+clickHouse.Database, "dry_run", *dryRun)
	if *testSlack {
		return poster.Post(ctx, cfg.Base.CoreName+" internal-monitoring: test message from the Go service ("+buildinfo.Version+"). Nothing is wrong.")
	}
	if *once {
		if !monitor.RunOnce(ctx) {
			flush()
			os.Exit(2)
		}
		return nil
	}
	monitor.Run(ctx)
	logger.Info("Stopped")
	return nil
}

type logPoster struct {
	log func(msg string, args ...any)
}

func (p logPoster) Post(_ context.Context, text string) error {
	p.log("Dry run, would post to Slack", "text", text)
	return nil
}
