package api

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/labstack/echo/v5"

	"action-delay-api/internal/db"
	"action-delay-api/internal/ingest"
)

const maxBody = 10 << 20

// read decodes a request's JSON.
func read(c *echo.Context, into any) error {
	err := json.NewDecoder(http.MaxBytesReader(c.Response(), c.Request().Body, maxBody)).Decode(into)
	if tooLarge := new(http.MaxBytesError); errors.As(err, &tooLarge) {
		return newError(http.StatusRequestEntityTooLarge, "request_too_large", "The request is too large")
	}
	if err != nil {
		return invalid("The request is not valid JSON.")
	}
	return nil
}

func (s *Server) saveResult(c *echo.Context) error {
	var result ingest.Result
	if err := read(c, &result); err != nil {
		return err
	}
	var problems []string
	need := func(name string, missing bool) {
		if missing {
			problems = append(problems, "The "+name+" field is required.")
		}
	}
	need("InternalJobName", result.InternalJobName == "")
	need("JobName", result.JobName == "")
	need("RunStatus", result.RunStatus == "")
	need("RunTime", result.RunTime == nil)
	if len(problems) > 0 {
		return invalid(problems...)
	}
	if err := s.Writer.Result(c.Request().Context(), result); err != nil {
		return &apiError{http.StatusInternalServerError, "Internal Error on saving the result", "internal_error", err}
	}
	return data(c, true)
}

func (s *Server) saveRows(c *echo.Context) error {
	var body struct {
		Data []ingest.Row `json:"data"`
	}
	if err := read(c, &body); err != nil {
		return err
	}
	if body.Data == nil {
		return invalid("The Data field is required.")
	}
	err := s.Writer.Rows(c.Request().Context(), body.Data)
	switch {
	case errors.Is(err, ingest.ErrTable):
		return newError(http.StatusBadRequest, "invalid_input_type", err.Error())
	case errors.Is(err, ingest.ErrColumn):
		return newError(http.StatusBadRequest, "invalid_column_name", err.Error())
	case err != nil:
		return &apiError{http.StatusInternalServerError, "Internal Error on inserting into Clickhouse", "internal_error", err}
	}
	return data(c, true)
}

// arrival says that what a job sent has reached its receiver. A receiver with a clock of its own
// sends ReceivedAt (Unix milliseconds); for a log line it is the moment the line gets here.
type arrival struct {
	Job        string
	ID         string
	ReceivedAt int64
	Attempt    int
}

func (s *Server) saveArrivals(c *echo.Context) error {
	now := time.Now().UnixMilli()
	var arrivals []arrival
	if err := read(c, &arrivals); err != nil {
		return err
	}
	for _, a := range arrivals {
		if a.Job == "" || a.ID == "" || a.Attempt < 1 {
			return invalid("Every arrival needs a job, an id and an attempt.")
		}
		if a.ReceivedAt == 0 {
			a.ReceivedAt = now
		}
		// Core reads this back: QueueDelayJob
		saved := db.SaveArrivalParams{JobName: a.Job, ID: a.ID, Arrival: fmt.Sprintf("%d %d", a.ReceivedAt, a.Attempt)}
		if err := s.DB.SaveArrival(c.Request().Context(), saved); err != nil {
			return err
		}
	}
	return data(c, true)
}
