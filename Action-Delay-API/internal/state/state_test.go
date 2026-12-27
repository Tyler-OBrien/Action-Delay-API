package state

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/prometheus/client_golang/prometheus/testutil"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"action-delay-api/internal/db"
	"action-delay-api/internal/roster"
)

type fake struct {
	jobs []db.JobStatesRow
	err  error
}

func (f fake) JobStates(context.Context) ([]db.JobStatesRow, error) { return f.jobs, f.err }

func (f fake) Locations(context.Context) ([]db.Location, error) {
	return []db.Location{
		{LocationName: "AMS", FriendlyLocationName: "Amsterdam", Provider: "X", LocationLatitude: 52.3086, LocationLongitude: 4.7639, Enabled: true},
		{LocationName: "SIN", Enabled: true}, {LocationName: "OFF"}, {LocationName: "NEW", Enabled: true},
	}, f.err
}

func (fake) Get(location string) *roster.Location {
	return map[string]*roster.Location{"AMS": {Health: "ok"}, "SIN": {Health: "down"}, "OFF": {Health: "ok"}}[location]
}

func TestCollector(t *testing.T) {
	at := time.Now().Truncate(time.Second)
	before, longAgo := at.Add(-time.Minute), at.AddDate(0, -1, 0)
	text, length := func(s string) *string { return &s }, func(n uint64) *uint64 { return &n }
	f := fake{jobs: []db.JobStatesRow{
		{InternalJobName: "done", JobType: "A", CurrentRunTime: &at, CurrentRunLengthMs: length(1500), CurrentRunStatus: text("Deployed")},
		{InternalJobName: "running", JobType: "A", CurrentRunTime: &at, CurrentRunStatus: text("Pending"),
			LastRunTime: &before, LastRunLengthMs: length(20), LastRunStatus: text("Deployed")},
		{InternalJobName: "failed", JobType: "B", CurrentRunTime: &at, CurrentRunLengthMs: length(9), CurrentRunStatus: text("API_Error")},
		{InternalJobName: "model", JobType: "AI", CurrentRunTime: &at, CurrentRunLengthMs: length(700), CurrentRunStatus: text("Success")},
		{InternalJobName: "never", JobType: "B"},
		{InternalJobName: "gone", JobType: "AI", CurrentRunTime: &longAgo, CurrentRunStatus: text("Success")},
	}}
	require.NoError(t, testutil.CollectAndCompare(Collector{DB: f, Health: f}, strings.NewReader(fmt.Sprintf(`
# HELP adp_job_last_run_duration_seconds What that run measured, or how long it took.
# TYPE adp_job_last_run_duration_seconds gauge
adp_job_last_run_duration_seconds{name="done",type="A"} 1.5
adp_job_last_run_duration_seconds{name="model",type="AI"} 0.7
adp_job_last_run_duration_seconds{name="running",type="A"} 0.02
# HELP adp_job_last_run_ok Whether that run succeeded.
# TYPE adp_job_last_run_ok gauge
adp_job_last_run_ok{name="done",type="A"} 1
adp_job_last_run_ok{name="failed",type="B"} 0
adp_job_last_run_ok{name="model",type="AI"} 1
adp_job_last_run_ok{name="running",type="A"} 1
# HELP adp_job_last_run_timestamp_seconds When the job's newest finished run started.
# TYPE adp_job_last_run_timestamp_seconds gauge
adp_job_last_run_timestamp_seconds{name="done",type="A"} %[1]d
adp_job_last_run_timestamp_seconds{name="failed",type="B"} %[1]d
adp_job_last_run_timestamp_seconds{name="model",type="AI"} %[1]d
adp_job_last_run_timestamp_seconds{name="running",type="A"} %[2]d
# HELP adp_location_healthy 1 when the location is fine, 0.5 when a part of it is down, 0 when it is down.
# TYPE adp_location_healthy gauge
adp_location_healthy{latitude="0.000",location="SIN",longitude="0.000",place="",provider=""} 0
adp_location_healthy{latitude="52.309",location="AMS",longitude="4.764",place="Amsterdam",provider="X"} 1
`, at.Unix(), before.Unix()))))

	f.err = errors.New("down")
	assert.Zero(t, testutil.CollectAndCount(Collector{DB: f, Health: f}), "a database that is down leaves the rest of the page intact")
}
