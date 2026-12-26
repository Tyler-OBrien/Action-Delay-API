package api

import (
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v5"

	"action-delay-api/internal/clickhouse"
)

// question is what a request for analytics asks about.
type question struct {
	clickhouse.Range
	metrics      []clickhouse.Metric
	leaveOutOurs bool // ExcludeInfrastructureFailures
}

// The metrics, by lower case. The latency has a different name for jobs and for locations, but
// both are understood everywhere.
var metricNames = func() map[string]clickhouse.Metric {
	metrics := map[string]clickhouse.Metric{}
	for _, stat := range []string{"min", "max", "avg", "median"} {
		metrics[stat+"runlength"] = clickhouse.Metric{Stat: stat}
		metrics[stat+"apiresponselatency"] = clickhouse.Metric{Stat: stat, Latency: true}
		metrics[stat+"edgeresponselatency"] = clickhouse.Metric{Stat: stat, Latency: true}
	}
	return metrics
}()

// parse reads the parameters that all analytics addresses share.
func parse(c *echo.Context, needMetrics bool) (question, error) {
	q := question{Range: clickhouse.Range{MaxPoints: 100}}
	given := map[string]string{} // by lower case
	for name, values := range c.QueryParams() {
		given[strings.ToLower(name)] = strings.TrimSpace(values[0])
	}

	var problems []string
	date := func(name string) time.Time {
		text := given[strings.ToLower(name)]
		if text == "" {
			problems = append(problems, "The "+name+" field is required.")
			return time.Time{}
		}
		value, ok := parseDate(text)
		if !ok {
			problems = append(problems, fmt.Sprintf("The value '%s' is not valid for %s.", text, name))
		}
		return value
	}
	q.End, q.Start = date("EndDateTime"), date("StartDateTime")
	if text := given["maxpoints"]; text != "" {
		value, err := strconv.Atoi(text)
		if err != nil {
			problems = append(problems, fmt.Sprintf("The value '%s' is not valid for MaxPoints.", text))
		}
		q.MaxPoints = value
	}
	if text := given["excludeinfrastructurefailures"]; text != "" {
		value, err := strconv.ParseBool(strings.ToLower(text))
		if err != nil {
			problems = append(problems, fmt.Sprintf("The value '%s' is not valid for ExcludeInfrastructureFailures.", text))
		}
		q.leaveOutOurs = value
	}
	if len(problems) > 0 {
		return q, invalid(problems...)
	}

	seen := map[clickhouse.Metric]bool{}
	for name := range strings.SplitSeq(given["metrics"], ",") {
		if metric, ok := metricNames[strings.ToLower(strings.TrimSpace(name))]; ok && !seen[metric] {
			seen[metric] = true
			q.metrics = append(q.metrics, metric)
		}
	}
	const badParam, badInput = "bad_query_param", "bad_input"
	refuse := func(kind, message string) (question, error) {
		return q, newError(http.StatusUnprocessableEntity, kind, message)
	}
	switch {
	case q.Start.Year() < 2000:
		return refuse(badParam, "Start DateTime has to be after the year 2000")
	case q.End.Year() < 2000:
		return refuse(badParam, "End DateTime has to be after the year 2000")
	case needMetrics && given["metrics"] == "":
		return refuse(badParam, "Query Params Metrics cannot be empty")
	case len(given["metrics"]) > 200:
		return refuse(badParam, "Query Params Metrics too long")
	case needMetrics && len(q.metrics) == 0:
		return refuse(badParam, "Query Params Metrics cannot be none/empty. ")
	case q.End.Equal(q.Start):
		return refuse(badInput, "End Date cannot be equal to Start Date")
	case q.End.Before(q.Start):
		return refuse(badInput, "End Date cannot be less then Start Date")
	case q.End.After(time.Now().Add(time.Hour)):
		return refuse(badInput, "End Date cannot be greater then current time")
	case q.MaxPoints < 10:
		return refuse(badInput, "Max Points can't be less then 10")
	case q.MaxPoints > 250:
		return refuse(badInput, "Max Points can't be greater then 250 (soft limit, open for adjusting)")
	}
	return q, nil
}

// within refuses a longer time than an address supports.
func (q question) within(days int) error {
	if q.End.Sub(q.Start) > time.Duration(days)*24*time.Hour {
		return newError(http.StatusUnprocessableEntity, "bad_query_param", fmt.Sprintf("This endpoint is limited to %d days.", days))
	}
	return nil
}

func invalid(problems ...string) error {
	return newError(http.StatusBadRequest, "resource_missing", fmt.Sprintf(
		"One or more validation errors occurred, Missing: %d Items, Errors: %s", len(problems), strings.Join(problems, " || ")))
}

// parseDate reads the ways people write a date. Without a time zone it is UTC.
func parseDate(text string) (time.Time, bool) {
	for _, layout := range []string{
		time.RFC3339, "2006-01-02T15:04Z07:00", "2006-01-02T15:04:05", "2006-01-02T15:04",
		"2006-01-02 15:04:05Z07:00", "2006-01-02 15:04:05", "2006-01-02 15:04", time.DateOnly,
		time.RFC1123, "1/2/2006 15:04:05", "1/2/2006 15:04", "1/2/2006",
	} {
		if value, err := time.Parse(layout, text); err == nil {
			return value.UTC(), true
		}
	}
	return time.Time{}, false
}
