package api

import (
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/labstack/echo/v5"

	"action-delay-api/internal/clickhouse"
	"action-delay-api/internal/names"
)

// series is an answer with points over time. Each address names what its points are about.
type series[Point any] struct {
	Points       []Point `json:"points"`
	LocationName string  `json:"locationName,omitempty"`
	RegionName   string  `json:"regionName,omitempty"`
	JobName      string  `json:"jobName"`
	Minutes      int     `json:"groupByMinutesInterval"` // the width of a point
}

func (s *Server) jobAnalytics(c *echo.Context) error {
	q, err := parse(c, true)
	if err != nil {
		return err
	}
	row, err := s.findJob(c, c.Param("job"))
	if err != nil {
		return err
	}
	points, minutes, err := s.ClickHouse.Analytics(c.Request().Context(), row.JobType, []string{row.InternalJobName}, nil, q.metrics, q.Range)
	if err != nil {
		return err
	}
	// ClickHouse gets a run when it is done. One that is still going on is the last point.
	if isUndeployed(row) && q.End.After(*row.CurrentRunTime) {
		point := clickhouse.Point{TimePeriod: row.CurrentRunTime.UTC(), Undeployed: true}
		point.SetRunLength(q.metrics, *row.CurrentRunLengthMs)
		points = append(points, point)
	}
	return data(c, series[clickhouse.Point]{Points: points, JobName: row.InternalJobName, Minutes: minutes})
}

func (s *Server) typeAnalytics(c *echo.Context) error {
	q, err := parse(c, false)
	if err != nil {
		return err
	}
	if len(q.metrics) == 0 {
		return newError(http.StatusUnprocessableEntity, "bad_input", "At least one field has to be selected")
	}
	jobType := c.Param("type")
	points, minutes, err := s.ClickHouse.Analytics(c.Request().Context(), jobType, s.Names.JobsOfType(jobType), nil, q.metrics, q.Range)
	if err != nil {
		return err
	}
	return data(c, series[clickhouse.Point]{Points: points, JobName: jobType, Minutes: minutes})
}

func (s *Server) locationAnalytics(c *echo.Context) error {
	q, err := parse(c, true)
	if err != nil {
		return err
	}
	location, ok := s.Names.Location(c.Param("location"))
	if !ok {
		return errLocation
	}
	return s.analyticsAt(c, q, []string{location}, location, "job")
}

func (s *Server) allLocationsAnalytics(c *echo.Context) error {
	q, err := parse(c, true)
	if err != nil {
		return err
	}
	return s.analyticsAt(c, q, s.Names.Locations(), "all", "job")
}

// regionAnalytics is about one job, or about several at once.
func (s *Server) regionAnalytics(c *echo.Context) error {
	q, err := parse(c, true)
	if err != nil {
		return err
	}
	locations, err := s.region(c)
	if err != nil {
		return err
	}
	param := "job"
	if c.Param("jobs") != "" {
		param = "jobs"
	}
	return s.analyticsAt(c, q, locations, c.Param("region"), param)
}

func (s *Server) analyticsAt(c *echo.Context, q question, locations []string, label, param string) error {
	jobs, jobType, err := s.sameType(c.Param(param))
	if err != nil {
		return err
	}
	points, minutes, err := s.ClickHouse.Analytics(c.Request().Context(), jobType, jobs, locations, q.metrics, q.Range)
	if err != nil {
		return err
	}
	return data(c, series[clickhouse.Point]{Points: points, LocationName: label, JobName: strings.Join(jobs, ","), Minutes: minutes})
}

func (s *Server) region(c *echo.Context) ([]string, error) {
	locations := s.Names.Region(c.Param("region"))
	if len(locations) == 0 {
		return nil, newError(http.StatusNotFound, "no_locations_for_region", "Could not find any locs for region")
	}
	return locations, nil
}

// sameType finds jobs from a list with commas. They must have the same type, because each type
// has its own tables.
func (s *Server) sameType(list string) (jobs []string, jobType string, err error) {
	const most = 20
	var first names.Job
	for name := range strings.SplitSeq(list, ",") {
		job, ok := s.Names.Job(name)
		switch {
		case !ok:
			return nil, "", errJob
		case slices.Contains(jobs, job.Name):
			continue
		case len(jobs) == 0:
			first = job
		case len(jobs) == most:
			return nil, "", newError(http.StatusBadRequest, "too_many_jobs", "Too many jobs specified, the limit is 20")
		case !strings.EqualFold(job.Type, first.Type):
			return nil, "", newError(http.StatusNotFound, "jobs_of_different_types", "You have specified jobs of different types which is disallowed")
		}
		jobs = append(jobs, job.Name)
	}
	return jobs, first.Type, nil
}

func (s *Server) answerRegions(c *echo.Context) error {
	q, err := parse(c, true)
	if err != nil {
		return err
	}
	locations, err := s.region(c)
	if err != nil {
		return err
	}
	job, ok := s.Names.Job(c.Param("job"))
	if !ok {
		return errJob
	}
	if !isPerf(job) {
		return newError(http.StatusNotFound, "job_type_not_supported_for_endpoint", "This endpoint only supports Perf type jobs.")
	}
	points, minutes, err := s.ClickHouse.AnswerRegions(c.Request().Context(), job.Name, locations, q.Range)
	if err != nil {
		return err
	}
	return data(c, series[clickhouse.RegionPoint]{Points: points, RegionName: c.Param("region"), JobName: job.Name, Minutes: minutes})
}

func isPerf(job names.Job) bool { return strings.EqualFold(job.Type, "Perf") }

func (s *Server) coloAnalytics(c *echo.Context) error {
	q, err := parse(c, false)
	if err != nil {
		return err
	}
	if err := q.within(31); err != nil {
		return err
	}
	location, ok := s.Names.Location(c.Param("location"))
	if !ok {
		return errLocation
	}
	job, ok := s.Names.Job(c.Param("job"))
	if !ok {
		return errJob
	}
	if !isPerf(job) {
		return newError(http.StatusBadRequest, "not_perf_job", "Colo analytics are only available for perf jobs")
	}
	points, minutes, err := s.ClickHouse.Colos(c.Request().Context(), job.Name, location, q.Range)
	if err != nil {
		return err
	}
	return data(c, series[clickhouse.ColoPoint]{Points: points, LocationName: location, JobName: job.Name, Minutes: minutes})
}

// errorPoint counts how often a job failed for one reason, in words.
type errorPoint struct {
	TimePeriod time.Time `json:"timePeriod"`
	JobName    string    `json:"jobName"`
	Error      string    `json:"error"`
	Count      uint64    `json:"count"`
}

func (s *Server) jobErrors(c *echo.Context) error {
	q, err := parse(c, true)
	if err != nil {
		return err
	}
	job, ok := s.Names.Job(c.Param("job"))
	if !ok {
		return errJob
	}
	return s.errors(c, q, job.Type, []string{job.Name}, job.Name)
}

func (s *Server) typeErrors(c *echo.Context) error {
	q, err := parse(c, true)
	if err != nil {
		return err
	}
	jobType := c.Param("type")
	return s.errors(c, q, jobType, s.Names.JobsOfType(jobType), jobType)
}

func (s *Server) errors(c *echo.Context, q question, jobType string, jobs []string, label string) error {
	ctx := c.Request().Context()
	points, minutes, err := s.ClickHouse.Errors(ctx, jobType, jobs, q.Range)
	if err != nil {
		return err
	}
	// ClickHouse only has a hash of each error. Its text is in Postgres.
	texts := map[string]string{}
	for _, point := range points {
		texts[point.ErrorHash] = "Unable to Resolve, Error Hash: " + point.ErrorHash
	}
	hashes := make([]string, 0, len(texts))
	for hash := range texts {
		hashes = append(hashes, hash)
	}
	known, err := s.DB.JobErrors(ctx, hashes)
	if err != nil {
		return err
	}
	for _, row := range known {
		texts[row.ErrorHash] = row.ErrorDescription
		if strings.TrimSpace(row.ErrorType) != "" {
			texts[row.ErrorHash] = "[" + row.ErrorType + "]: " + row.ErrorDescription
		}
	}
	return data(c, series[errorPoint]{JobName: label, Minutes: minutes, Points: convert(points, func(point clickhouse.ErrorPoint) errorPoint {
		return errorPoint{point.TimePeriod, point.JobName, texts[point.ErrorHash], point.Count}
	})})
}

type successRate struct {
	JobName      string                    `json:"jobName"`
	Minutes      int                       `json:"groupByMinutesInterval"`
	SuccessCount uint64                    `json:"successCount"`
	TotalCount   uint64                    `json:"totalCount"`
	SuccessRate  *float64                  `json:"successRate,omitempty"`
	Points       []clickhouse.SuccessPoint `json:"points"`
}

func (s *Server) successRate(c *echo.Context) error {
	q, err := parse(c, false)
	if err != nil {
		return err
	}
	if err := q.within(31); err != nil {
		return err
	}
	job, ok := s.Names.Job(c.Param("job"))
	if !ok {
		return errJob
	}
	points, minutes, err := s.ClickHouse.Successes(c.Request().Context(), job.Type, job.Name, q.leaveOutOurs, q.Range)
	if err != nil {
		return err
	}
	answer := successRate{JobName: job.Name, Minutes: minutes, Points: points}
	for _, point := range points {
		answer.SuccessCount += point.SuccessCount
		answer.TotalCount += point.TotalCount
	}
	if answer.TotalCount > 0 {
		rate := clickhouse.Percent(answer.SuccessCount, answer.TotalCount)
		answer.SuccessRate = &rate
	}
	return data(c, answer)
}
