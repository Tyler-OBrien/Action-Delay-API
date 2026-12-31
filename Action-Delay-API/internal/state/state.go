// Package state offers the state of the jobs and locations as numbers for Prometheus: which jobs
// fail or have stopped, and which locations are down.
package state

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/prometheus/client_golang/prometheus"

	"action-delay-api/internal/db"
	"action-delay-api/internal/roster"
)

var (
	labels   = []string{"name", "type"}
	started  = prometheus.NewDesc("adp_job_last_run_timestamp_seconds", "When the job's newest finished run started.", labels, nil)
	duration = prometheus.NewDesc("adp_job_last_run_duration_seconds", "What that run measured, or how long it took.", labels, nil)
	ok       = prometheus.NewDesc("adp_job_last_run_ok", "Whether that run succeeded.", labels, nil)
	healthy  = prometheus.NewDesc("adp_location_healthy", "1 when the location is fine, 0.5 when a part of it is down, 0 when it is down.",
		[]string{"location", "place", "provider", "latitude", "longitude"}, nil)
)

// goneAfter is how long a job that no longer runs, such as a retired AI model, stays in the numbers.
const goneAfter = 7 * 24 * time.Hour

type querier interface {
	JobStates(ctx context.Context) ([]db.JobStatesRow, error)
	Locations(ctx context.Context) ([]db.Location, error)
}

type health interface {
	Get(location string) *roster.Location
}

// Collector reads the state each time the numbers are asked for.
type Collector struct {
	DB     querier
	Health health
}

func (Collector) Describe(ch chan<- *prometheus.Desc) {
	ch <- started
	ch <- duration
	ch <- ok
	ch <- healthy
}

func (c Collector) Collect(ch chan<- prometheus.Metric) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := errors.Join(c.jobs(ctx, ch), c.locations(ctx, ch)); err != nil {
		slog.Warn("Could not read the state of the jobs and locations", "error", err)
	}
}

func (c Collector) jobs(ctx context.Context, ch chan<- prometheus.Metric) error {
	jobs, err := c.DB.JobStates(ctx)
	if err != nil {
		return err
	}
	for _, job := range jobs {
		at, length, status := job.CurrentRunTime, job.CurrentRunLengthMs, job.CurrentRunStatus
		if status == nil || *status == "Pending" || *status == "Undeployed" {
			at, length, status = job.LastRunTime, job.LastRunLengthMs, job.LastRunStatus
		}
		if at == nil || status == nil || time.Since(*at) > goneAfter {
			continue
		}
		send := func(desc *prometheus.Desc, value float64) {
			ch <- prometheus.MustNewConstMetric(desc, prometheus.GaugeValue, value, job.InternalJobName, job.JobType)
		}
		send(started, float64(at.UnixMilli())/1000)
		if *status != "Deployed" && *status != "Success" { // the AI and performance jobs say Success
			send(ok, 0)
			continue
		}
		send(ok, 1)
		if length != nil {
			send(duration, float64(*length)/1000)
		}
	}
	return nil
}

func (c Collector) locations(ctx context.Context, ch chan<- prometheus.Metric) error {
	locations, err := c.DB.Locations(ctx)
	if err != nil {
		return err
	}
	for _, l := range locations {
		health := c.Health.Get(l.LocationName)
		if !l.Enabled || health == nil {
			continue
		}
		value, known := map[string]float64{"ok": 1, "degraded": 0.5, "restarting": 0.5}[health.Health]
		if !known {
			value = 0
		}
		ch <- prometheus.MustNewConstMetric(healthy, prometheus.GaugeValue, value, l.LocationName, l.FriendlyLocationName, l.Provider,
			fmt.Sprintf("%.3f", l.LocationLatitude), fmt.Sprintf("%.3f", l.LocationLongitude))
	}
	return nil
}
