package api

import (
	"encoding/json"
	"errors"
	"net/http"

	"github.com/labstack/echo/v5"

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
