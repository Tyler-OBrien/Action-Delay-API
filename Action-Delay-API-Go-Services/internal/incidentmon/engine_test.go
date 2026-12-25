package incidentmon

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type fakeStore struct {
	jobs      []Job
	jobsErr   error
	active    map[string]*Incident
	createErr map[string]error // by rule ID

	created, updated, ended []Incident
}

func (f *fakeStore) Jobs(context.Context) ([]Job, error) { return f.jobs, f.jobsErr }

func (f *fakeStore) ActiveIncidents(context.Context) (map[string]*Incident, error) {
	out := map[string]*Incident{}
	for ruleID, incident := range f.active {
		clone := *incident
		out[ruleID] = &clone
	}
	return out, nil
}

func (f *fakeStore) Create(_ context.Context, incident *Incident) error {
	if err := f.createErr[incident.RuleID]; err != nil {
		return err
	}
	f.created = append(f.created, *incident)
	if f.active == nil {
		f.active = map[string]*Incident{}
	}
	clone := *incident
	f.active[incident.RuleID] = &clone
	return nil
}

func (f *fakeStore) Update(_ context.Context, incident *Incident) error {
	f.updated = append(f.updated, *incident)
	clone := *incident
	f.active[incident.RuleID] = &clone
	return nil
}

func (f *fakeStore) End(_ context.Context, incident *Incident) error {
	f.ended = append(f.ended, *incident)
	delete(f.active, incident.RuleID)
	return nil
}

type fakeMetrics struct {
	errorCounts   map[string]uint64
	baselines     map[string]Baseline
	recentMedians map[string]float64
	cron, ci      map[string]time.Time
	fail          map[string]error // by "errors", "baselines", "recent", "cron", "yabs_results"
}

func (f *fakeMetrics) ErrorCounts(context.Context) (map[string]uint64, error) {
	return f.errorCounts, f.fail["errors"]
}

func (f *fakeMetrics) Baselines(context.Context) (map[string]Baseline, error) {
	return f.baselines, f.fail["baselines"]
}

func (f *fakeMetrics) RecentMedians(context.Context) (map[string]float64, error) {
	return f.recentMedians, f.fail["recent"]
}

func (f *fakeMetrics) Latest(_ context.Context, table string, _ []string) (map[string]time.Time, error) {
	if err := f.fail[table]; err != nil {
		return nil, err
	}
	if table == "cron" {
		return f.cron, nil
	}
	return f.ci, nil
}

type fakeSlack struct {
	posts []string
	err   error
}

func (f *fakeSlack) Post(_ context.Context, text string) error {
	f.posts = append(f.posts, text)
	return f.err
}

// healthy returns metrics in which nothing is wrong.
func healthy() *fakeMetrics {
	metrics := &fakeMetrics{
		errorCounts:   map[string]uint64{},
		baselines:     map[string]Baseline{"dns": {StdDev: 1_129, Median: 3_708}, "bunnypurge": {StdDev: 6_095, Median: 481}},
		recentMedians: map[string]float64{"dns": 3_700, "bunnypurge": 490},
		cron:          map[string]time.Time{},
		ci:            map[string]time.Time{},
	}
	for _, source := range CronSources {
		metrics.cron[source] = now.Add(-30 * time.Second)
	}
	for _, source := range CISources {
		metrics.ci[source.Name] = now.Add(-10 * time.Minute)
	}
	return metrics
}

func newEngine(store *fakeStore, metrics *fakeMetrics) (*Engine, *fakeSlack, *bytes.Buffer) {
	if store.jobs == nil {
		store.jobs = []Job{deployed("bunnypurge", "BunnyDelay", 512, 480), deployed("dns", "CloudflareDelay", 3_700, 3_710)}
	}
	logs := &bytes.Buffer{}
	slack := &fakeSlack{}
	return &Engine{
		Logger: slog.New(slog.NewTextHandler(logs, nil)), Store: store, Metrics: metrics, Slack: slack,
		Interval: time.Minute, Now: func() time.Time { return now },
	}, slack, logs
}

func TestQuietRoundWritesNothing(t *testing.T) {
	store := &fakeStore{}
	engine, slack, logs := newEngine(store, healthy())
	assert.True(t, engine.RunOnce(context.Background()))
	assert.Empty(t, store.created)
	assert.Empty(t, store.updated)
	assert.Empty(t, store.ended)
	assert.Empty(t, slack.posts)
	// One summary line a round, where the .NET service wrote one per rule (3,627 by 01:30 UTC).
	assert.Equal(t, 1, strings.Count(logs.String(), "\n"))
	assert.Contains(t, logs.String(), "msg=\"Round over\" rules=19 violated=0 opened=0 closed=0 active_before=0")
}

func TestIncidentLifeCycle(t *testing.T) {
	store := &fakeStore{}
	metrics := healthy()
	engine, slack, _ := newEngine(store, metrics)

	// Round 1: dns has three API errors in two minutes.
	metrics.errorCounts["dns"] = 3
	assert.True(t, engine.RunOnce(context.Background()))
	require.Len(t, store.created, 1)
	opened := store.created[0]
	assert.Regexp(t, `^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$`, opened.ID)
	assert.Equal(t, Incident{ID: opened.ID, RuleID: "dns_errors", InternalRuleID: "dns_errors", Target: "dns",
		TargetType: SingleJob, Type: "CloudflareDelay", StartedAt: now, CurrentValue: "3", ThresholdValue: "2"}, opened)
	require.Len(t, slack.posts, 1)
	assert.Equal(t, ":rotating_light: *INCIDENT DETECTED* :rotating_light:\n*Job Name:* dns\n*Job Type:* SingleJob\n*Type:* dns_errors\n"+
		"*Detected At:* 2026-12-12 01:30:00 UTC\n*Value:* 3ms\n*Threshold:* 2ms\n*Id:* "+opened.ID+"\n\n", slack.posts[0])

	// Round 2: seven errors. The same incident, with the new value, and nothing posted.
	metrics.errorCounts["dns"] = 7
	engine.Now = func() time.Time { return now.Add(time.Minute) }
	assert.True(t, engine.RunOnce(context.Background()))
	assert.Len(t, store.created, 1)
	require.Len(t, store.updated, 1)
	assert.Equal(t, opened.ID, store.updated[0].ID)
	assert.Equal(t, "7", store.updated[0].CurrentValue)
	assert.Len(t, slack.posts, 1)

	// Round 3: recovered.
	metrics.errorCounts["dns"] = 1
	engine.Now = func() time.Time { return now.Add(2 * time.Minute) }
	assert.True(t, engine.RunOnce(context.Background()))
	require.Len(t, store.ended, 1)
	ended := store.ended[0]
	assert.Equal(t, opened.ID, ended.ID)
	assert.Equal(t, "1", ended.CurrentValue, "closed with the last reading")
	require.NotNil(t, ended.EndedAt)
	assert.Equal(t, now.Add(2*time.Minute), *ended.EndedAt)
	require.Len(t, slack.posts, 2)
	assert.Equal(t, ":white_check_mark: *INCIDENT RESOLVED* :white_check_mark:\n*Job Name:* dns\n*Job Type:* SingleJob\n*Type:* dns_errors\n"+
		"*Detected At:* 2026-12-12 01:30:00 UTC\n*Value:* 1ms\n*Threshold:* 2ms\n*Id:* "+opened.ID+"\n", slack.posts[1])
	assert.Empty(t, store.active)
}

func TestRulesThatShareAnIDShareAnIncident(t *testing.T) {
	// bunnypurge's previous run took 140 s. The five minute median is fine, the latest-run rule is not.
	store := &fakeStore{jobs: []Job{deployed("bunnypurge", "BunnyDelay", 512, 140_156)}}
	metrics := healthy()
	engine, slack, _ := newEngine(store, metrics)
	engine.RunOnce(context.Background())
	require.Len(t, store.created, 1)
	assert.Equal(t, "bunnypurge_runlength", store.created[0].RuleID)
	assert.Equal(t, "bunnypurge_runlength_active", store.created[0].InternalRuleID)
	assert.Equal(t, "140156", store.created[0].CurrentValue)
	assert.Equal(t, "138285", store.created[0].ThresholdValue)
	assert.Contains(t, slack.posts[0], "*Value:* 2.3m\n*Threshold:* 2.3m\n")

	// Next round both rules are fine: closed with the reading of the rule that opened it.
	store.jobs = []Job{deployed("bunnypurge", "BunnyDelay", 512, 495)}
	engine.RunOnce(context.Background())
	require.Len(t, store.ended, 1)
	assert.Equal(t, "512", store.ended[0].CurrentValue)
	assert.Equal(t, "138285", store.ended[0].ThresholdValue)
}

func TestClosingKeepsTheValuesWhenTheRuleHasNone(t *testing.T) {
	// The job's runs are now Errored, so the latest-run rule has no reading. The .NET service
	// wrote NULL here, which the table refuses.
	store := &fakeStore{
		jobs: []Job{{InternalName: "bunnypurge", Type: "BunnyDelay", CurrentStatus: "Errored", LastStatus: "Errored"}},
		active: map[string]*Incident{"bunnypurge_runlength": {ID: "id-1", RuleID: "bunnypurge_runlength",
			InternalRuleID: "bunnypurge_runlength_active", Target: "bunnypurge", StartedAt: now.Add(-10 * time.Minute),
			CurrentValue: "140156", ThresholdValue: "138285"}},
	}
	metrics := healthy()
	delete(metrics.recentMedians, "bunnypurge")
	engine, _, _ := newEngine(store, metrics)
	engine.RunOnce(context.Background())
	require.Len(t, store.ended, 1)
	assert.Equal(t, "140156", store.ended[0].CurrentValue)
	assert.Equal(t, "138285", store.ended[0].ThresholdValue)
}

func TestStaleSourceOpensOneIncidentNamedAfterTheSource(t *testing.T) {
	store := &fakeStore{}
	metrics := healthy()
	metrics.ci["pages"] = now.Add(-3 * time.Hour)
	metrics.ci["cfcontainers"] = now.Add(-4 * time.Hour)
	engine, slack, _ := newEngine(store, metrics)
	assert.True(t, engine.RunOnce(context.Background()))
	require.Len(t, store.created, 1, "the CI sources share one incident")
	incident := store.created[0]
	assert.Equal(t, "cicd_monitoring_staleness", incident.RuleID)
	assert.Equal(t, "cicd_monitoring_staleness_pages", incident.InternalRuleID, "the column the .NET build left NULL")
	assert.Equal(t, "pages", incident.Target)
	assert.Equal(t, DataSource, incident.TargetType)
	assert.Equal(t, "cron", incident.Type)
	assert.Equal(t, "2026-12-11 22:30:00", incident.CurrentValue)
	assert.Equal(t, "Within 02:00:00", incident.ThresholdValue)
	assert.Contains(t, slack.posts[0], "*Job Name:* pages\n*Job Type:* DataSource\n*Type:* cicd_monitoring_staleness\n")
	assert.Contains(t, slack.posts[0], "*Value:* 2026-12-11 22:30:00\n*Threshold:* Within 02:00:00\n")

	// pages recovers, cfcontainers has not: the incident stays open.
	metrics.ci["pages"] = now
	engine.RunOnce(context.Background())
	assert.Empty(t, store.ended)
	require.Len(t, store.updated, 1)
	assert.Equal(t, "2026-12-11 21:30:00", store.updated[0].CurrentValue)
}

func TestOneFailedSaveDoesNotStopTheRound(t *testing.T) {
	// Live, one failing insert was thrown out of the whole round, every round.
	store := &fakeStore{createErr: map[string]error{"bunnypurge_errors": errors.New("null value in column violates not-null constraint")}}
	metrics := healthy()
	metrics.errorCounts = map[string]uint64{"bunnypurge": 9, "dns": 9}
	metrics.cron["cron-champacct"] = now.Add(-time.Hour)
	engine, _, logs := newEngine(store, metrics)
	assert.False(t, engine.RunOnce(context.Background()))
	require.Len(t, store.created, 2)
	assert.Equal(t, "dns_errors", store.created[0].RuleID)
	assert.Equal(t, "cron_table_staleness", store.created[1].RuleID)
	assert.Contains(t, logs.String(), `level=ERROR msg="Could not save the incident" rule=bunnypurge_errors`)
}

func TestClickHouseOutageLeavesIncidentsAsTheyAre(t *testing.T) {
	store := &fakeStore{active: map[string]*Incident{
		"dns_errors": {ID: "id-1", RuleID: "dns_errors", InternalRuleID: "dns_errors", Target: "dns", StartedAt: now, CurrentValue: "5", ThresholdValue: "2"},
	}}
	metrics := healthy()
	down := errors.New("clickhouse: connection refused")
	metrics.fail = map[string]error{"errors": down, "baselines": down, "recent": down, "cron": down, "yabs_results": down}
	engine, slack, logs := newEngine(store, metrics)
	assert.False(t, engine.RunOnce(context.Background()))
	assert.Empty(t, store.created, "an unreadable source is not a stale one")
	assert.Empty(t, store.ended, "and an unreadable error count is not zero errors")
	assert.Empty(t, slack.posts)
	assert.Equal(t, 5, strings.Count(logs.String(), "level=ERROR"))
}

func TestPostgresOutageSkipsTheRound(t *testing.T) {
	store := &fakeStore{jobsErr: errors.New("failed to connect: connection refused")}
	engine, _, logs := newEngine(store, healthy())
	assert.False(t, engine.RunOnce(context.Background()))
	assert.Contains(t, logs.String(), "Could not read the jobs")
	assert.NotContains(t, logs.String(), "Round over")
}

func TestSlackRouting(t *testing.T) {
	store := &fakeStore{}
	metrics := healthy()
	metrics.errorCounts = map[string]uint64{"bunnypurge": 9, "dns": 9}
	engine, slack, _ := newEngine(store, metrics)
	bunny := &fakeSlack{}
	engine.BunnySlack = bunny
	engine.RunOnce(context.Background())
	require.Len(t, bunny.posts, 1)
	assert.Contains(t, bunny.posts[0], "*Job Name:* bunnypurge\n")
	require.Len(t, slack.posts, 1)
	assert.Contains(t, slack.posts[0], "*Job Name:* dns\n")

	// Without a Bunny webhook everything goes to the one there is; with none, only the table.
	store = &fakeStore{}
	engine, slack, _ = newEngine(store, metrics)
	engine.RunOnce(context.Background())
	assert.Len(t, slack.posts, 2)
	store = &fakeStore{}
	engine, _, _ = newEngine(store, metrics)
	engine.Slack = nil
	assert.True(t, engine.RunOnce(context.Background()))
	assert.Len(t, store.created, 2)
}

func TestSlackFailureKeepsTheIncident(t *testing.T) {
	store := &fakeStore{}
	metrics := healthy()
	metrics.errorCounts["dns"] = 9
	engine, slack, logs := newEngine(store, metrics)
	slack.err = errors.New("slack webhook: HTTP 500: oops")
	assert.True(t, engine.RunOnce(context.Background()))
	assert.Len(t, store.created, 1)
	assert.Contains(t, logs.String(), "level=WARN")
}

func TestDryRunWritesAndPostsNothing(t *testing.T) {
	store := &fakeStore{active: map[string]*Incident{
		"bunnypurge_errors": {ID: "id-1", RuleID: "bunnypurge_errors", InternalRuleID: "bunnypurge_errors", Target: "bunnypurge", StartedAt: now},
	}}
	metrics := healthy()
	metrics.errorCounts["dns"] = 9
	engine, slack, logs := newEngine(store, metrics)
	engine.DryRun = true
	assert.True(t, engine.RunOnce(context.Background()))
	assert.Empty(t, store.created)
	assert.Empty(t, store.ended)
	assert.Empty(t, slack.posts)
	assert.Contains(t, logs.String(), `msg="Incident opened" rule=dns_errors`)
	assert.Contains(t, logs.String(), `msg="Incident closed" rule=bunnypurge_errors`)
	assert.Contains(t, logs.String(), "opened=1 closed=1 active_before=1")
}

func TestFormatMilliseconds(t *testing.T) {
	for input, want := range map[string]string{
		"850": "850ms", "999": "999ms", "1000": "1.0s", "25086": "25.1s", "140156": "2.3m", "9001727": "2.5h",
		"110784784": "1.3d", "0": "0ms", "": "", "NaN": "NaN", "2026-12-11 22:30:00": "2026-12-11 22:30:00",
		"Within 02:00:00": "Within 02:00:00", "Never": "Never",
	} {
		assert.Equal(t, want, FormatMilliseconds(input), input)
	}
}

type fakeQuerier struct {
	rows    map[string][][]string // by a word in the query
	queries []string
	err     error
}

func (f *fakeQuerier) Query(_ context.Context, query string) ([][]string, error) {
	f.queries = append(f.queries, query)
	if f.err != nil {
		return nil, f.err
	}
	for word, rows := range f.rows {
		if strings.Contains(query, word) {
			return rows, nil
		}
	}
	return nil, nil
}

func TestClickHouseMetrics(t *testing.T) {
	querier := &fakeQuerier{rows: map[string][][]string{
		"api_errors":   {{"dns", "3"}},
		"stddevPop":    {{"workerlogs", "816216.7179627923", "25086"}, {"idle", "nan", "nan"}},
		"5 MINUTE":     {{"workerlogs", "25086.5"}},
		"yabs_results": {{"blacksmith", "1797034385"}},
	}}
	metrics := ClickHouseMetrics{DB: querier}
	ctx := context.Background()

	counts, err := metrics.ErrorCounts(ctx)
	require.NoError(t, err)
	assert.Equal(t, map[string]uint64{"dns": 3}, counts)

	baselines, err := metrics.Baselines(ctx)
	require.NoError(t, err)
	assert.Equal(t, Baseline{StdDev: 816216.7179627923, Median: 25086}, baselines["workerlogs"])
	assert.True(t, baselines["idle"].Median != baselines["idle"].Median, "nan is read as NaN")

	medians, err := metrics.RecentMedians(ctx)
	require.NoError(t, err)
	assert.Equal(t, map[string]float64{"workerlogs": 25086.5}, medians)

	latest, err := metrics.Latest(ctx, "yabs_results", []string{"pages", "black'smith"})
	require.NoError(t, err)
	assert.Equal(t, "2026-12-12T00:13:05Z", latest["blacksmith"].UTC().Format(time.RFC3339))
	assert.Equal(t, `SELECT source, toUnixTimestamp(max(timestamp)) FROM yabs_results WHERE source IN ('pages', 'black\'smith') AND timestamp > now() - INTERVAL 168 HOUR GROUP BY source`,
		querier.queries[len(querier.queries)-1])

	querier.rows = map[string][][]string{"api_errors": {{"dns", "many"}}, "stddevPop": {{"dns"}}}
	_, err = metrics.ErrorCounts(ctx)
	assert.Error(t, err)
	_, err = metrics.Baselines(ctx)
	assert.Error(t, err)

	querier.err = errors.New("down")
	_, err = metrics.RecentMedians(ctx)
	assert.EqualError(t, err, "down")
}

func TestRunStopsWithTheContext(t *testing.T) {
	engine, _, _ := newEngine(&fakeStore{}, healthy())
	engine.Interval = 2 * time.Millisecond
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Millisecond)
	defer cancel()
	engine.Run(ctx) // returns
}
