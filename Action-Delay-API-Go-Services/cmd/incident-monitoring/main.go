// Command incident-monitoring keeps Core's "Incident" table: it opens an incident when a job's
// API errors or run length, or a data source's freshness, break a rule, and closes it when they
// recover. It reads the .NET service's appsettings.json from the working directory. See
// internal/incidentmon.
package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"action-delay-services/internal/buildinfo"
	"action-delay-services/internal/chhttp"
	"action-delay-services/internal/config"
	"action-delay-services/internal/connstr"
	"action-delay-services/internal/incidentmon"
	"action-delay-services/internal/slack"
	"action-delay-services/internal/telemetry"
)

// settings is the part of the .NET appsettings.json that is used.
type settings struct {
	Base struct {
		PostgresConnectionString   string
		ClickhouseConnectionString string
		// The live file has SLACK_WEBHOOK_URL. The last .NET source read SlackWebhookUrl. Either works.
		SlackWebhookURLOld   string `json:"SLACK_WEBHOOK_URL"`
		SlackWebhookURL      string `json:"SlackWebhookUrl"`
		BunnySlackWebhookURL string `json:"BunnySlackWebhookUrl"`
	}
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "incident-monitoring:", err)
		os.Exit(1)
	}
}

func run(args []string) error {
	flags := flag.NewFlagSet("incident-monitoring", flag.ContinueOnError)
	showVersion := flags.Bool("version", false, "print the version and exit")
	configPath := flags.String("config", "appsettings.json", "settings file")
	once := flags.Bool("once", false, "run one round and exit; the exit code is 2 if part of it failed")
	dryRun := flags.Bool("dry-run", false, "log what would be written and posted, and do neither")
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
	postgres, err := connstr.ParsePostgres(cfg.Base.PostgresConnectionString)
	if err != nil {
		return err
	}
	clickHouse, err := connstr.ParseClickHouse(cfg.Base.ClickhouseConnectionString)
	if err != nil {
		return err
	}
	// The .NET service read SENTRY_DSN and never used it.
	logger, flush, err := telemetry.Setup("incident-monitoring", "")
	if err != nil {
		return err
	}
	defer flush()

	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	poolConfig, err := pgxpool.ParseConfig(postgres.DSN())
	if err != nil {
		return err
	}
	poolConfig.MaxConns = 2
	pool, err := pgxpool.NewWithConfig(ctx, poolConfig) // connects on first use, and again after an outage
	if err != nil {
		return err
	}
	defer pool.Close()

	engine := &incidentmon.Engine{
		Logger:   logger,
		Store:    incidentmon.PostgresStore{Pool: pool},
		Metrics:  incidentmon.ClickHouseMetrics{DB: chhttp.New(clickHouse)},
		DryRun:   *dryRun,
		Interval: time.Minute,
		Now:      time.Now,
	}
	webhook := cfg.Base.SlackWebhookURL
	if webhook == "" {
		webhook = cfg.Base.SlackWebhookURLOld
	}
	if webhook != "" {
		engine.Slack = slack.New(webhook)
	}
	if cfg.Base.BunnySlackWebhookURL != "" {
		engine.BunnySlack = slack.New(cfg.Base.BunnySlackWebhookURL)
	}
	logger.Info("Starting", "version", buildinfo.Version, "go", buildinfo.GoVersion(),
		"postgres", fmt.Sprintf("%s:%d/%s", postgres.Host, postgres.Port, postgres.Database),
		"clickhouse", clickHouse.URL()+clickHouse.Database,
		"slack", webhook != "", "bunny_slack", cfg.Base.BunnySlackWebhookURL != "", "dry_run", *dryRun)
	if *once {
		if !engine.RunOnce(ctx) {
			flush()
			os.Exit(2)
		}
		return nil
	}
	engine.Run(ctx)
	logger.Info("Stopped")
	return nil
}
