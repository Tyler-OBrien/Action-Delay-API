// Package internalmon watches one core's own databases. Once a minute it reads the newest job
// run from Postgres and from ClickHouse and posts to Slack when either is more than two minutes
// old, or cannot be read at all.
package internalmon

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"action-delay-services/internal/connstr"
)

// Source reads the time of the newest job run from one database. A nil time with no error means
// the database answered but had nothing.
type Source interface {
	Latest(ctx context.Context) (*time.Time, error)
}

// Poster sends an alert.
type Poster interface {
	Post(ctx context.Context, text string) error
}

// Monitor is the loop.
type Monitor struct {
	Logger     *slog.Logger
	CoreName   string
	Postgres   Source
	ClickHouse Source
	Slack      Poster

	Interval     time.Duration // pause between rounds
	MaxAge       time.Duration // older than this is a delay
	CheckTimeout time.Duration // limit on one database read
	Now          func() time.Time
}

// New returns a Monitor with the .NET service's timings: a round a minute, two minutes allowed.
func New(logger *slog.Logger, coreName string, postgres, clickHouse Source, slack Poster) *Monitor {
	return &Monitor{
		Logger: logger, CoreName: coreName, Postgres: postgres, ClickHouse: clickHouse, Slack: slack,
		Interval: time.Minute, MaxAge: 2 * time.Minute, CheckTimeout: 30 * time.Second, Now: time.Now,
	}
}

// Run checks until ctx ends.
func (m *Monitor) Run(ctx context.Context) {
	for {
		m.RunOnce(ctx)
		select {
		case <-ctx.Done():
			return
		case <-time.After(m.Interval):
		}
	}
}

// RunOnce does one round and reports whether both databases were fresh.
func (m *Monitor) RunOnce(ctx context.Context) bool {
	postgres, postgresOK := m.check(ctx, "Postgres", m.Postgres)
	clickHouse, clickHouseOK := m.check(ctx, "Clickhouse", m.ClickHouse)
	if ctx.Err() != nil {
		return false
	}
	m.Logger.Info(fmt.Sprintf("Run Over: Postgres Sync Latest Data: %s, Clickhouse Sync Latest Data: %s", postgres, clickHouse))
	return postgresOK && clickHouseOK
}

// check reads one source, alerts if needed, and returns its age as text for the summary line.
func (m *Monitor) check(ctx context.Context, name string, source Source) (string, bool) {
	checkCtx, cancel := context.WithTimeout(ctx, m.CheckTimeout)
	defer cancel()
	latest, err := source.Latest(checkCtx)
	if ctx.Err() != nil {
		return "N/A", false // stopping, not a failure
	}
	upper := strings.ToUpper(name)
	switch {
	case err != nil:
		m.Logger.Error(name+" check failed", "error", err.Error())
		m.alert(ctx, name, fmt.Sprintf(":rotating_light: %s CHECK FAILED :rotating_light:\n%s: %s could not be checked: %s",
			upper, upper, m.CoreName, err))
		return "N/A", false
	case latest == nil:
		m.Logger.Error(name + " has no job runs")
		m.alert(ctx, name, fmt.Sprintf(":rotating_light: %s CHECK FAILED :rotating_light:\n%s: %s has no job runs at all.",
			upper, upper, m.CoreName))
		return "N/A", false
	}
	age := m.Now().Sub(*latest)
	text := formatMinutes(age) + " minutes ago"
	if age > m.MaxAge {
		m.alert(ctx, name, fmt.Sprintf(":rotating_light: %s DELAY DETECTED :rotating_light:\n%s: %s has no job updates in the past %s minutes..",
			upper, upper, m.CoreName, formatMinutes(age)))
		return text, false
	}
	return text, true
}

func (m *Monitor) alert(ctx context.Context, name, text string) {
	if err := m.Slack.Post(ctx, text); err != nil {
		m.Logger.Error("Failed to send webhook", "about", name, "error", err.Error())
		return
	}
	m.Logger.Info("Fired Alert about " + name + " Sync")
}

func formatMinutes(d time.Duration) string {
	return strconv.FormatFloat(d.Minutes(), 'f', 2, 64)
}

// PostgresSource reads the newest "CurrentRunTime" in Core's "Jobs" table. It connects for each
// read: once a minute does not need a pool, and a fresh connection is what notices a database
// that went away.
type PostgresSource struct {
	DSN string
}

// Latest implements Source. Jobs that have never run (NULL) are skipped.
func (p PostgresSource) Latest(ctx context.Context) (*time.Time, error) {
	conn, err := pgx.Connect(ctx, p.DSN)
	if err != nil {
		return nil, err
	}
	defer conn.Close(context.WithoutCancel(ctx))
	var latest *time.Time
	if err := conn.QueryRow(ctx, `SELECT max("CurrentRunTime") FROM "Jobs"`).Scan(&latest); err != nil {
		return nil, err
	}
	return latest, nil
}

// ClickHouseSource reads the newest run_time in job_runs over ClickHouse's HTTP interface, the
// one the .NET client used.
type ClickHouseSource struct {
	Settings connstr.ClickHouse
	Client   *http.Client
}

// clickHouseQuery looks at two days only, as the .NET query did, so it stays cheap.
const clickHouseQuery = "SELECT toUnixTimestamp(run_time) FROM job_runs WHERE run_time > now() - INTERVAL 2 DAY ORDER BY run_time DESC LIMIT 1 FORMAT TabSeparated"

// Latest implements Source.
func (c ClickHouseSource) Latest(ctx context.Context) (*time.Time, error) {
	target := c.Settings.URL() + "?database=" + url.QueryEscape(c.Settings.Database)
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, target, strings.NewReader(clickHouseQuery))
	if err != nil {
		return nil, err
	}
	request.Header.Set("X-ClickHouse-User", c.Settings.User)
	request.Header.Set("X-ClickHouse-Key", c.Settings.Password)
	client := c.Client
	if client == nil {
		client = http.DefaultClient
	}
	response, err := client.Do(request)
	if err != nil {
		return nil, err
	}
	defer response.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(response.Body, 4096))
	if err != nil {
		return nil, err
	}
	body := strings.TrimSpace(string(raw))
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("clickhouse answered HTTP %d: %s", response.StatusCode, body)
	}
	if body == "" {
		return nil, nil // nothing in two days
	}
	seconds, err := strconv.ParseInt(body, 10, 64)
	if err != nil {
		return nil, errors.New("clickhouse answered something that is not a time: " + body)
	}
	latest := time.Unix(seconds, 0)
	return &latest, nil
}
