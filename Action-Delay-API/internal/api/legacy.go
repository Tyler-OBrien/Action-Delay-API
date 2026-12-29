package api

import (
	"context"
	"net/http"
	"slices"
	"strconv"
	"time"

	"github.com/labstack/echo/v5"

	"action-delay-api/internal/clickhouse"
	"action-delay-api/internal/db"
)

const (
	keepQuick  = time.Minute
	staleQuick = time.Hour // medians of a day and longer hardly change in that time
)

// currentRun is a job as under /v2, without the "data" around it.
func (s *Server) currentRun(c *echo.Context) error {
	row, err := s.findJob(c, c.ParamOr("job", "worker"))
	if err != nil {
		return err
	}
	return send(c, http.StatusOK, newJob(row))
}

func (s *Server) quickJob(c *echo.Context) error {
	job, ok := s.Names.Job(c.Param("job"))
	if !ok {
		return errJob
	}
	var rows []clickhouse.Quick
	if job.Type != "Perf" && job.Type != "AI" { // these have no run length to give
		var err error
		if rows, err = s.quick(c.Request().Context(), job.Type); err != nil {
			return err
		}
	}
	return send(c, http.StatusOK, clickhouse.QuickOfJob(rows, job.Name))
}

func (s *Server) quickType(c *echo.Context) error {
	jobType, ok := s.Names.Type(c.Param("type"))
	if !ok {
		return newError(http.StatusNotFound, "job_not_found", "Could not find jobs by this type")
	}
	rows, err := s.quick(c.Request().Context(), jobType)
	if err != nil {
		return err
	}
	return send(c, http.StatusOK, rows)
}

func (s *Server) quick(ctx context.Context, jobType string) ([]clickhouse.Quick, error) {
	return remember(ctx, &s.cache, "quick "+jobType, keepQuick, staleQuick, func(ctx context.Context) ([]clickhouse.Quick, error) {
		return s.ClickHouse.Quick(ctx, jobType, s.Names.JobsOfType(jobType))
	})
}

// workerRuns answers with the last three hours of the "worker" job and, while a run is going on,
// that run.
func (s *Server) workerRuns(c *echo.Context) error {
	runs, err := remember(c.Request().Context(), &s.cache, "worker runs", keepQuick, 0, s.ClickHouse.WorkerRuns)
	if err != nil {
		return err
	}
	job, err := s.DB.Job(c.Request().Context(), "worker")
	if err != nil && !db.NotFound(err) {
		return err
	}
	if isUndeployed(job) {
		started := job.CurrentRunTime.UnixMilli()
		runs = append(slices.Clip(runs), clickhouse.WorkerRun{ // Clip: the list in the cache stays as it is
			Time: strconv.FormatInt(started, 10), Length: *job.CurrentRunLengthMs, RunTime: started, Deployed: "False"})
	}
	return send(c, http.StatusOK, runs)
}

// isUndeployed reports whether a run is going on whose change can't be seen everywhere yet.
func isUndeployed(job db.Job) bool {
	return job.CurrentRunStatus != nil && *job.CurrentRunStatus == "Undeployed" && job.CurrentRunLengthMs != nil && job.CurrentRunTime != nil
}

// purgeText answers with the text a purge job wrote last. The job purges this address and waits
// until the locations see the new text.
func (s *Server) purgeText(job, tag string) echo.HandlerFunc {
	return func(c *echo.Context) error {
		text, err := s.DB.PurgeText(c.Request().Context(), job)
		if err != nil && !db.NotFound(err) {
			return err
		}
		if tag != "" {
			c.Response().Header().Set("Cache-Tag", tag)
		}
		return c.String(http.StatusOK, text)
	}
}

// The jobs whose text can be read under /v1/purge-text.
var purgeJobs = []string{"purge", "purgetag", "bunnypurge", "fastlypurge", "vercelpurge", "azurepurge"}

// sharedPurgeText is the same for every CDN, from whichever of our servers is nearest to it. Core
// asks here too, until each server has a new text, before it purges.
func (s *Server) sharedPurgeText(c *echo.Context) error {
	job := c.Param("job")
	if !slices.Contains(purgeJobs, job) {
		return errJob
	}
	// Each CDN is told to cache it anyway. Not no-store: Azure Front Door never caches that.
	c.Response().Header().Set("Cache-Control", "public, max-age=0")
	return s.purgeText(job, "")(c)
}
