package internalmon

import (
	"bytes"
	"context"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"action-delay-services/internal/connstr"
)

var now = time.Date(2026, 12, 12, 1, 30, 0, 0, time.UTC)

type fakeSource struct {
	age   time.Duration
	none  bool
	err   error
	calls int
}

func (f *fakeSource) Latest(context.Context) (*time.Time, error) {
	f.calls++
	if f.err != nil {
		return nil, f.err
	}
	if f.none {
		return nil, nil
	}
	latest := now.Add(-f.age)
	return &latest, nil
}

type fakeSlack struct {
	posts []string
	err   error
}

func (f *fakeSlack) Post(_ context.Context, text string) error {
	f.posts = append(f.posts, text)
	return f.err
}

func newMonitor(postgres, clickHouse *fakeSource, slack *fakeSlack) (*Monitor, *bytes.Buffer) {
	logs := &bytes.Buffer{}
	monitor := New(slog.New(slog.NewTextHandler(logs, nil)), "SIN", postgres, clickHouse, slack)
	monitor.Now = func() time.Time { return now }
	return monitor, logs
}

func TestFreshDatabasesPostNothing(t *testing.T) {
	// The usual minute: the live log reads "0.26 minutes ago" and "0.11 minutes ago".
	slack := &fakeSlack{}
	monitor, logs := newMonitor(&fakeSource{age: 15709 * time.Millisecond}, &fakeSource{age: 6464 * time.Millisecond}, slack)
	assert.True(t, monitor.RunOnce(context.Background()))
	assert.Empty(t, slack.posts)
	assert.Contains(t, logs.String(), `msg="Run Over: Postgres Sync Latest Data: 0.26 minutes ago, Clickhouse Sync Latest Data: 0.11 minutes ago"`)
}

func TestExactlyTwoMinutesIsNotLate(t *testing.T) {
	slack := &fakeSlack{}
	monitor, _ := newMonitor(&fakeSource{age: 2 * time.Minute}, &fakeSource{age: 2 * time.Minute}, slack)
	assert.True(t, monitor.RunOnce(context.Background()))
	assert.Empty(t, slack.posts)
}

func TestDelayAlertsKeepTheDotNetText(t *testing.T) {
	slack := &fakeSlack{}
	monitor, logs := newMonitor(&fakeSource{age: 150 * time.Second}, &fakeSource{age: 26 * time.Hour}, slack)
	assert.False(t, monitor.RunOnce(context.Background()))
	assert.Equal(t, []string{
		":rotating_light: POSTGRES DELAY DETECTED :rotating_light:\nPOSTGRES: SIN has no job updates in the past 2.50 minutes..",
		":rotating_light: CLICKHOUSE DELAY DETECTED :rotating_light:\nCLICKHOUSE: SIN has no job updates in the past 1560.00 minutes..",
	}, slack.posts)
	assert.Contains(t, logs.String(), "Fired Alert about Postgres Sync")
	assert.Contains(t, logs.String(), "Fired Alert about Clickhouse Sync")
	assert.Contains(t, logs.String(), "Postgres Sync Latest Data: 2.50 minutes ago")
}

func TestAlertRepeatsEveryRound(t *testing.T) {
	slack := &fakeSlack{}
	monitor, _ := newMonitor(&fakeSource{age: 5 * time.Minute}, &fakeSource{age: time.Second}, slack)
	for range 3 {
		monitor.RunOnce(context.Background())
	}
	assert.Len(t, slack.posts, 3)
}

// The SIN host's journal holds 2,178 "Failed to connect to 127.0.0.1:5432 ... Connection refused"
// errors from the .NET service. None of them reached Slack, and ClickHouse was not checked while
// Postgres was down.
func TestUnreachableDatabaseAlertsAndTheOtherIsStillChecked(t *testing.T) {
	slack := &fakeSlack{}
	postgres := &fakeSource{err: errors.New("failed to connect to `user=adp database=postgres`: 127.0.0.1:5432 (localhost): dial error: connection refused")}
	clickHouse := &fakeSource{age: 10 * time.Minute}
	monitor, logs := newMonitor(postgres, clickHouse, slack)
	assert.False(t, monitor.RunOnce(context.Background()))
	require.Len(t, slack.posts, 2)
	assert.Equal(t, ":rotating_light: POSTGRES CHECK FAILED :rotating_light:\nPOSTGRES: SIN could not be checked: failed to connect to `user=adp database=postgres`: 127.0.0.1:5432 (localhost): dial error: connection refused", slack.posts[0])
	assert.True(t, strings.HasPrefix(slack.posts[1], ":rotating_light: CLICKHOUSE DELAY DETECTED"))
	assert.Equal(t, 1, clickHouse.calls)
	assert.Contains(t, logs.String(), "level=ERROR")
	assert.Contains(t, logs.String(), "Postgres Sync Latest Data: N/A, Clickhouse Sync Latest Data: 10.00 minutes ago")
}

func TestEmptyDatabaseAlerts(t *testing.T) {
	slack := &fakeSlack{}
	monitor, _ := newMonitor(&fakeSource{none: true}, &fakeSource{none: true}, slack)
	assert.False(t, monitor.RunOnce(context.Background()))
	assert.Equal(t, []string{
		":rotating_light: POSTGRES CHECK FAILED :rotating_light:\nPOSTGRES: SIN has no job runs at all.",
		":rotating_light: CLICKHOUSE CHECK FAILED :rotating_light:\nCLICKHOUSE: SIN has no job runs at all.",
	}, slack.posts)
}

func TestSlackFailureIsLoggedAndTheRoundGoesOn(t *testing.T) {
	slack := &fakeSlack{err: errors.New("slack webhook: HTTP 404: no_service")}
	monitor, logs := newMonitor(&fakeSource{age: time.Hour}, &fakeSource{age: time.Hour}, slack)
	assert.False(t, monitor.RunOnce(context.Background()))
	assert.Len(t, slack.posts, 2)
	assert.Equal(t, 2, strings.Count(logs.String(), `msg="Failed to send webhook"`))
	assert.NotContains(t, logs.String(), "Fired Alert")
}

func TestStoppingIsNotReportedAsAFailure(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	slack := &fakeSlack{}
	monitor, logs := newMonitor(&fakeSource{err: context.Canceled}, &fakeSource{err: context.Canceled}, slack)
	monitor.Run(ctx) // returns at once
	assert.Empty(t, slack.posts)
	assert.NotContains(t, logs.String(), "ERROR")
}

func TestRunRepeatsUntilStopped(t *testing.T) {
	postgres, clickHouse := &fakeSource{age: time.Second}, &fakeSource{age: time.Second}
	monitor, _ := newMonitor(postgres, clickHouse, &fakeSlack{})
	monitor.Interval = 5 * time.Millisecond
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Millisecond)
	defer cancel()
	monitor.Run(ctx)
	assert.GreaterOrEqual(t, postgres.calls, 3)
	assert.Equal(t, postgres.calls, clickHouse.calls)
}

func clickHouseServer(t *testing.T, status int, body string, seen *string) ClickHouseSource {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		query, _ := io.ReadAll(r.Body)
		if seen != nil {
			*seen = r.Method + " " + r.URL.RawQuery + " " + r.Header.Get("X-ClickHouse-User") + ":" + r.Header.Get("X-ClickHouse-Key") + " " + string(query)
		}
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}))
	t.Cleanup(server.Close)
	host, port, _ := strings.Cut(strings.TrimPrefix(server.URL, "http://"), ":")
	settings, err := connstr.ParseClickHouse("Host=" + host + ";Port=" + port + ";Username=reader;password=pw;Database=default")
	require.NoError(t, err)
	return ClickHouseSource{Settings: settings}
}

func TestClickHouseSource(t *testing.T) {
	var seen string
	// What the live server answered: "1797038850\n".
	source := clickHouseServer(t, http.StatusOK, "1797038850\n", &seen)
	latest, err := source.Latest(context.Background())
	require.NoError(t, err)
	require.NotNil(t, latest)
	assert.Equal(t, "2026-12-12T01:27:30Z", latest.UTC().Format(time.RFC3339))
	assert.Equal(t, "POST database=default reader:pw "+clickHouseQuery, seen)

	// No rows in the last two days: the .NET service threw on this and stayed silent.
	source = clickHouseServer(t, http.StatusOK, "", nil)
	latest, err = source.Latest(context.Background())
	require.NoError(t, err)
	assert.Nil(t, latest)

	// What the live server answers to a query it cannot run.
	source = clickHouseServer(t, http.StatusNotFound, "Code: 47. DB::Exception: Unknown expression identifier `nope`. (UNKNOWN_IDENTIFIER)\n", nil)
	_, err = source.Latest(context.Background())
	assert.EqualError(t, err, "clickhouse answered HTTP 404: Code: 47. DB::Exception: Unknown expression identifier `nope`. (UNKNOWN_IDENTIFIER)")

	source = clickHouseServer(t, http.StatusOK, "<html>", nil)
	_, err = source.Latest(context.Background())
	assert.ErrorContains(t, err, "not a time")
}

func TestPostgresSourceReportsARefusedConnection(t *testing.T) {
	// Nothing listens on port 1. This is the failure the SIN host had.
	pg, err := connstr.ParsePostgres("Server=127.0.0.1;Port=1;Username=adp;Password=secret-pw;Database=postgres")
	require.NoError(t, err)
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, err = PostgresSource{DSN: pg.DSN()}.Latest(ctx)
	require.Error(t, err)
	assert.Contains(t, err.Error(), "connection refused")
	assert.NotContains(t, err.Error(), "secret-pw", "the error is posted to Slack")
}
