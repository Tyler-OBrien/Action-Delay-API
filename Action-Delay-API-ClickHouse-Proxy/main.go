// Command adp-proxy sits in front of ClickHouse. It answers the website's
// read-only GraphQL questions, and forwards Grafana's SQL after pointing time
// series at the prepared table and point width that suit their range.
package main

import (
	"context"
	"errors"
	"flag"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"adp-proxy/internal/config"
	"adp-proxy/internal/gql"
	"adp-proxy/internal/obs"
	"adp-proxy/internal/proxy"
	"adp-proxy/internal/rewrite"

	"github.com/getsentry/sentry-go"
	"github.com/labstack/echo/v4"
	"github.com/labstack/echo/v4/middleware"
)

func main() {
	cfgPath := flag.String("config", "config.yaml", "path to config file")
	flag.Parse()

	cfg, err := config.Load(*cfgPath)
	if err != nil {
		// Logging isn't up yet; fail loudly to stderr.
		panic(err)
	}

	ctx := context.Background()
	o, err := obs.Init(ctx, cfg)
	if err != nil {
		panic(err)
	}

	rw := rewrite.New(cfg)
	p, err := proxy.New(cfg, rw, o)
	if err != nil {
		o.Logger.Error("init proxy", "err", err)
		o.Shutdown(ctx)
		os.Exit(1)
	}

	e := echo.New()
	e.HideBanner = true
	e.HidePort = true
	e.Use(obs.Requests(o.Tracer)) // outermost: the trace covers everything
	e.Use(middleware.Recover())   // catches the repanic, writes the 500
	if o.SentryEnabled {
		e.Use(sentryMiddleware()) // innermost: recovers -> reports panic -> repanics
	}

	// GraphQL registers first: the proxy's catch-all would otherwise swallow
	// its path and forward the request to ClickHouse as if it were SQL.
	if cfg.GraphQL.Enabled {
		schema, err := gql.Build(cfg, gql.NewResolver(cfg, p))
		if err != nil {
			o.Logger.Error("build graphql schema", "err", err)
			o.Shutdown(ctx)
			os.Exit(1)
		}
		gql.NewHandler(schema, &cfg.GraphQL).Register(e)
		o.Logger.Info("graphql enabled", "path", cfg.GraphQL.Path,
			"families", len(cfg.Families), "generic_tables", len(cfg.GraphQL.GenericTables))
	}
	p.Register(e)

	// The GraphQL endpoint is public and unauthenticated, so the listener needs
	// its own timeouts — Go's defaults are none, and a stalled client would
	// otherwise hold a connection open indefinitely. WriteTimeout must stay
	// above graphql.timeoutSeconds, or a legitimate slow query has its response
	// cut off mid-flight.
	srv := &http.Server{
		Addr:              cfg.Listen,
		Handler:           e,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      time.Duration(cfg.GraphQL.TimeoutSeconds+30) * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	failed := make(chan error, 1)
	go func() {
		o.Logger.Info("adp-proxy listening", "addr", cfg.Listen, "upstream", cfg.ClickHouse.Upstream)
		failed <- srv.ListenAndServe()
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGINT, syscall.SIGTERM)
	select {
	case err := <-failed: // such as a port that is taken: exit, so systemd tries again
		o.Logger.Error("server stopped", "err", err)
		o.Shutdown(ctx)
		os.Exit(1)
	case <-stop:
	}

	o.Logger.Info("shutting down")
	shutCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutCtx); err != nil {
		o.Logger.Error("graceful shutdown", "err", err)
	}
	o.Shutdown(shutCtx)
}

// sentryMiddleware is a small echo/v4-native replacement for sentryecho (whose
// current release targets echo/v5). It gives each request its own Sentry hub,
// repanics so Echo's Recover still produces the 500, and reports only genuine
// failures — panics and 5xx errors — never a query the proxy merely declined to
// accelerate.
func sentryMiddleware() echo.MiddlewareFunc {
	return func(next echo.HandlerFunc) echo.HandlerFunc {
		return func(c echo.Context) (err error) {
			hub := sentry.CurrentHub().Clone()
			r := c.Request()
			ctx := sentry.SetHubOnContext(r.Context(), hub)
			c.SetRequest(r.WithContext(ctx))
			hub.Scope().SetRequest(r)
			defer func() {
				if rec := recover(); rec != nil {
					hub.RecoverWithContext(ctx, rec)
					panic(rec)
				}
			}()
			err = next(c)
			if err != nil {
				var he *echo.HTTPError
				if !errors.As(err, &he) || he.Code >= http.StatusInternalServerError {
					hub.CaptureException(err)
				}
			}
			return err
		}
	}
}
