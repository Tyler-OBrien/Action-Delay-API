package api

import (
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v5"

	"action-delay-api/internal/db"
	"action-delay-api/internal/live"
)

// job is the state of a job. The predicted fields are the run that says most about the delay
// right now: the current one once it is done or has taken longer than five seconds, else the last.
type job struct {
	JobName            string     `json:"jobName"`
	InternalJobName    string     `json:"internalJobName"`
	JobType            string     `json:"jobType"`
	JobDescription     string     `json:"jobDescription"`
	LastRunTime        *time.Time `json:"lastRunTime,omitempty"`
	LastRunLengthMs    *uint64    `json:"lastRunLengthMs,omitempty"`
	LastRunStatus      *string    `json:"lastRunStatus,omitempty"`
	CurrentRunTime     *time.Time `json:"currentRunTime,omitempty"`
	CurrentRunLengthMs *uint64    `json:"currentRunLengthMs,omitempty"`
	CurrentRunStatus   *string    `json:"currentRunStatus,omitempty"`
	PredictedLengthMs  *uint64    `json:"predictedDelayLengthMs,omitempty"`
	PredictedRunTime   *time.Time `json:"predictedRunTime,omitempty"`
	PredictedRunStatus *string    `json:"predictedRunStatus,omitempty"`
}

func newJob(row db.Job) job {
	j := job{
		JobName:            row.JobName,
		InternalJobName:    row.InternalJobName,
		JobType:            row.JobType,
		JobDescription:     row.JobDescription,
		LastRunTime:        utc(row.LastRunTime),
		LastRunLengthMs:    row.LastRunLengthMs,
		LastRunStatus:      row.LastRunStatus,
		CurrentRunTime:     utc(row.CurrentRunTime),
		CurrentRunLengthMs: row.CurrentRunLengthMs,
		CurrentRunStatus:   row.CurrentRunStatus,
	}
	if isCurrent(row) {
		j.PredictedLengthMs, j.PredictedRunTime, j.PredictedRunStatus = j.CurrentRunLengthMs, j.CurrentRunTime, j.CurrentRunStatus
	} else {
		j.PredictedLengthMs, j.PredictedRunTime, j.PredictedRunStatus = j.LastRunLengthMs, j.LastRunTime, j.LastRunStatus
	}
	return j
}

func isCurrent(row db.Job) bool {
	if row.CurrentRunStatus == nil {
		return false
	}
	return strings.EqualFold(*row.CurrentRunStatus, "Deployed") ||
		strings.EqualFold(*row.CurrentRunStatus, "Undeployed") && row.CurrentRunLengthMs != nil && *row.CurrentRunLengthMs > 5000
}

func utc(t *time.Time) *time.Time {
	if t == nil {
		return nil
	}
	u := t.UTC()
	return &u
}

// convert turns rows into answers. No rows are an empty list, not null.
func convert[From, To any](rows []From, one func(From) To) []To {
	list := make([]To, len(rows))
	for i, row := range rows {
		list[i] = one(row)
	}
	return list
}

func (s *Server) jobs(c *echo.Context) error {
	jobType, ok := s.Names.Type(c.ParamOr("type", "CloudflareDelay"))
	if !ok {
		return data(c, []job{})
	}
	rows, err := s.DB.JobsByType(c.Request().Context(), jobType)
	if err != nil {
		return err
	}
	return data(c, convert(rows, newJob))
}

// findJob reads the job that the address names.
func (s *Server) findJob(c *echo.Context, name string) (db.Job, error) {
	known, ok := s.Names.Job(name)
	if !ok {
		return db.Job{}, errJob
	}
	row, err := s.DB.Job(c.Request().Context(), known.Name)
	if db.NotFound(err) {
		return db.Job{}, errJob
	}
	return row, err
}

// liveUpdates sends the updates of one job or one type of job until the visitor leaves.
func (s *Server) liveUpdates(c *echo.Context) error {
	var topic string
	if name := c.QueryParam("job"); name != "" {
		known, ok := s.Names.Job(name)
		if !ok {
			return errJob
		}
		topic = live.JobTopic(known.Name)
	} else {
		jobType, ok := s.Names.Type(c.QueryParam("type"))
		if !ok {
			return errType
		}
		topic = live.TypeTopic(jobType)
	}
	if !s.Hub.Serve(c.Response(), c.Request(), topic) {
		c.Response().Header().Set("Retry-After", "60")
		return errBusy
	}
	return nil
}

func (s *Server) job(c *echo.Context) error {
	row, err := s.findJob(c, c.Param("job"))
	if err != nil {
		return err
	}
	return data(c, newJob(row))
}

// streamDeck is a job's delay as ready-made text, for simple displays.
type streamDeck struct {
	JobName         string `json:"jobName"`
	InternalJobName string `json:"internalJobName"`
	Text            string `json:"predictedText"`
	TimeText        string `json:"predictedTimeText"`
	StatusText      string `json:"predictedStatusText"`
}

func (s *Server) streamDeck(c *echo.Context) error {
	row, err := s.findJob(c, c.Param("job"))
	if err != nil {
		return err
	}
	j := newJob(row)
	deck := streamDeck{JobName: j.JobName, InternalJobName: j.InternalJobName}
	if j.PredictedLengthMs != nil {
		deck.Text = lengthText(*j.PredictedLengthMs)
	}
	if j.PredictedRunTime != nil {
		deck.TimeText = agoText(time.Since(*j.PredictedRunTime))
	}
	if j.PredictedRunStatus != nil {
		deck.StatusText = *j.PredictedRunStatus
	}
	return data(c, deck)
}

// lengthText writes a length in its largest unit with up to three decimals, like "1.047s".
func lengthText(ms uint64) string {
	size, unit := uint64(1000), "s"
	switch {
	case ms >= 86_400_000:
		size, unit = 86_400_000, "d"
	case ms >= 3_600_000:
		size, unit = 3_600_000, "h"
	case ms >= 60_000:
		size, unit = 60_000, "m"
	}
	thousandths := (ms*1000 + size/2) / size
	return strconv.FormatFloat(float64(thousandths)/1000, 'f', -1, 64) + unit
}

func agoText(ago time.Duration) string {
	const day = 24 * time.Hour
	count := func(unit time.Duration) string { return strconv.Itoa(int(ago / unit)) }
	switch {
	case ago < 0:
		return "0 seconds ago" // the clocks of two servers differ a little
	case ago >= time.Second && ago < 2*time.Second:
		return "one second ago"
	case ago < time.Minute:
		return count(time.Second) + " seconds ago"
	case ago < 2*time.Minute:
		return "a minute ago"
	case ago < 45*time.Minute:
		return count(time.Minute) + " minutes ago"
	case ago < 90*time.Minute:
		return "an hour ago"
	case ago < day:
		return count(time.Hour) + " hours ago"
	case ago < 2*day:
		return "yesterday"
	case ago < 30*day:
		return count(day) + " days ago"
	case ago < 60*day:
		return "one month ago"
	case ago < 360*day:
		return count(30*day) + " months ago"
	case ago < 730*day:
		return "one year ago"
	default:
		return count(365*day) + " years ago"
	}
}

// jobAtLocation is the state of a job at one location.
type jobAtLocation struct {
	LocationName       string     `json:"locationName"`
	JobName            string     `json:"jobName"`
	InternalJobName    string     `json:"internalJobName"`
	LastRunTime        *time.Time `json:"lastRunTime,omitempty"`
	LastRunLengthMs    *uint64    `json:"lastRunLengthMs,omitempty"`
	LastRunStatus      *string    `json:"lastRunStatus,omitempty"`
	CurrentRunTime     *time.Time `json:"currentRunTime,omitempty"`
	CurrentRunLengthMs *uint64    `json:"currentRunLengthMs,omitempty"`
	CurrentRunStatus   *string    `json:"currentRunStatus,omitempty"`
	ColoID             int32      `json:"coloId"`
}

func newJobAtLocation(row db.JobLocation) jobAtLocation {
	return jobAtLocation{
		LocationName:       row.LocationName,
		JobName:            row.JobName,
		InternalJobName:    row.InternalJobName,
		LastRunTime:        utc(row.LastRunTime),
		LastRunLengthMs:    row.LastRunLengthMs,
		LastRunStatus:      row.LastRunStatus,
		CurrentRunTime:     utc(row.CurrentRunTime),
		CurrentRunLengthMs: row.CurrentRunLengthMs,
		CurrentRunStatus:   row.CurrentRunStatus,
		ColoID:             row.ColoID,
	}
}

func (s *Server) jobLocations(c *echo.Context) error {
	known, ok := s.Names.Job(c.Param("job"))
	if !ok {
		return errJob
	}
	rows, err := s.DB.JobLocations(c.Request().Context(), known.Name)
	if err != nil {
		return err
	}
	return data(c, convert(rows, newJobAtLocation))
}

func (s *Server) jobLocation(c *echo.Context) error {
	known, ok := s.Names.Job(c.Param("job"))
	if !ok {
		return errJob
	}
	location, ok := s.Names.Location(c.Param("location"))
	if !ok {
		return errLocation
	}
	row, err := s.DB.JobLocation(c.Request().Context(), db.JobLocationParams{InternalJobName: known.Name, LocationName: location})
	if db.NotFound(err) {
		return errJobLocation
	}
	if err != nil {
		return err
	}
	return data(c, newJobAtLocation(row))
}
