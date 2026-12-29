package chsync

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/testutil"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"action-delay-services/internal/chhttp"
)

func withMetrics(f *fixture) *prometheus.Registry {
	registry := prometheus.NewRegistry()
	f.worker.Metrics = NewMetrics(registry, []string{f.worker.Table})
	return registry
}

func errorCount(f *fixture, kind string) float64 {
	return testutil.ToFloat64(f.worker.Metrics.errors.WithLabelValues(f.worker.Table, kind))
}

// observations returns how many values a table's histogram has and their sum.
func observations(t *testing.T, registry *prometheus.Registry, name string) (uint64, float64) {
	t.Helper()
	families, err := registry.Gather()
	require.NoError(t, err)
	for _, family := range families {
		if family.GetName() == name {
			histogram := family.GetMetric()[0].GetHistogram()
			return histogram.GetSampleCount(), histogram.GetSampleSum()
		}
	}
	t.Fatalf("no metric %s", name)
	return 0, 0
}

func TestMetricsForAnInsertedBatch(t *testing.T) {
	f := newFixture("job_runs", jobRunsColumns)
	registry := withMetrics(f)
	f.consumer.state = ConsumerState{AckPending: 8, Redelivered: 2, Pending: 1500}
	old := fakeMessage{data: compressed(jobRun("dns")), acked: &f.acked, name: "1", published: time.Now().Add(-40 * time.Second)}
	recent := fakeMessage{data: compressed(jobRun("waf")), acked: &f.acked, name: "2", published: time.Now().Add(-time.Second)}
	f.consumer.batches = [][]Message{{recent, old, f.message("3", jobRunsMessage)}} // the third has no publish time
	f.worker.RefreshState(context.Background())
	started := float64(time.Now().Unix())
	require.True(t, f.worker.RunOnce(context.Background()))

	m := f.worker.Metrics
	assert.Equal(t, 3.0, testutil.ToFloat64(m.rows.WithLabelValues("job_runs")))
	assert.Equal(t, 1.0, testutil.ToFloat64(m.batches.WithLabelValues("job_runs")))
	assert.Equal(t, 1500.0, testutil.ToFloat64(m.pending.WithLabelValues("job_runs")))
	assert.Equal(t, 8.0, testutil.ToFloat64(m.ackPending.WithLabelValues("job_runs")))
	assert.Equal(t, 2.0, testutil.ToFloat64(m.redelivered.WithLabelValues("job_runs")))
	assert.GreaterOrEqual(t, testutil.ToFloat64(m.lastFetch.WithLabelValues("job_runs")), started)
	assert.GreaterOrEqual(t, testutil.ToFloat64(m.lastInsert.WithLabelValues("job_runs")), started)
	for _, kind := range errorKinds {
		assert.Zero(t, errorCount(f, kind), kind)
	}
	count, _ := observations(t, registry, "clickhouse_sync_insert_duration_seconds")
	assert.EqualValues(t, 1, count)
	// One value a batch: how long the oldest row waited.
	count, sum := observations(t, registry, "clickhouse_sync_row_delay_seconds")
	assert.EqualValues(t, 1, count)
	assert.InDelta(t, 40, sum, 2)
}

func TestMetricsWhenNothingArrives(t *testing.T) {
	// An idle table: the fetch time moves, so a stopped worker can be told from a quiet one.
	f := newFixture("job_runs", jobRunsColumns)
	withMetrics(f)
	started := float64(time.Now().Unix())
	require.True(t, f.worker.RunOnce(context.Background()))
	m := f.worker.Metrics
	assert.GreaterOrEqual(t, testutil.ToFloat64(m.lastFetch.WithLabelValues("job_runs")), started)
	assert.Zero(t, testutil.ToFloat64(m.lastInsert.WithLabelValues("job_runs")))
	assert.Zero(t, testutil.ToFloat64(m.rows.WithLabelValues("job_runs")))
	assert.Zero(t, testutil.ToFloat64(m.batches.WithLabelValues("job_runs")))
}

func TestMetricsCountEachKindOfFailure(t *testing.T) {
	// NATS does not answer: the fetch time does not move.
	f := newFixture("job_runs", jobRunsColumns)
	withMetrics(f)
	f.consumer.fetchErr = errors.New("nats: no responders available for request")
	f.consumer.stateErr = errors.New("nats: timeout")
	f.worker.RefreshState(context.Background())
	require.False(t, f.worker.RunOnce(context.Background()))
	assert.Equal(t, 1.0, errorCount(f, ErrFetch))
	assert.Equal(t, 1.0, errorCount(f, ErrState))
	assert.Zero(t, testutil.ToFloat64(f.worker.Metrics.lastFetch.WithLabelValues("job_runs")))

	// ClickHouse is down: nothing counted as inserted.
	f = newFixture("job_runs", jobRunsColumns)
	registry := withMetrics(f)
	f.consumer.batches = [][]Message{{f.message("1", jobRun("dns")), f.message("2", jobRun("waf"))}}
	ctx, stop := context.WithCancel(context.Background())
	f.database.fail = func(string) error { stop(); return errors.New("connection refused") }
	require.False(t, f.worker.RunOnce(ctx))
	assert.Equal(t, 1.0, errorCount(f, ErrInsert))
	assert.Zero(t, errorCount(f, ErrRow))
	assert.Zero(t, testutil.ToFloat64(f.worker.Metrics.rows.WithLabelValues("job_runs")))
	count, _ := observations(t, registry, "clickhouse_sync_insert_duration_seconds")
	assert.Zero(t, count)

	// One row refused, one unreadable message, two rows in.
	f = newFixture("job_runs", jobRunsColumns)
	withMetrics(f)
	f.consumer.batches = [][]Message{{
		f.message("1", jobRun("dns")), f.message("bad", jobRun("refused")), f.message("other", cronMessage), f.message("4", jobRun("waf")),
	}}
	f.database.fail = func(body string) error {
		if strings.Contains(body, "refused") {
			return &chhttp.StatusError{Code: 400, Message: "Cannot parse input"}
		}
		return nil
	}
	require.False(t, f.worker.RunOnce(context.Background()))
	assert.Equal(t, 1.0, errorCount(f, ErrDecode))
	assert.Equal(t, 2.0, errorCount(f, ErrInsert), "the batch, then the half with the bad row")
	assert.Equal(t, 1.0, errorCount(f, ErrRow))
	assert.Equal(t, 2.0, testutil.ToFloat64(f.worker.Metrics.rows.WithLabelValues("job_runs")))

	// The table is missing here.
	f = newFixture("job_runs", map[string]string{})
	withMetrics(f)
	f.consumer.batches = [][]Message{{f.message("1", jobRun("dns"))}}
	require.False(t, f.worker.RunOnce(context.Background()))
	assert.Equal(t, 1.0, errorCount(f, ErrColumns))

	// The row is in but the ack was lost.
	f = newFixture("job_runs", jobRunsColumns)
	withMetrics(f)
	f.consumer.batches = [][]Message{{fakeMessage{data: compressed(jobRun("dns")), acked: &f.acked, name: "1", err: errors.New("nats: connection closed")}}}
	require.True(t, f.worker.RunOnce(context.Background()))
	assert.Equal(t, 1.0, errorCount(f, ErrAck))
	assert.Equal(t, 1.0, testutil.ToFloat64(f.worker.Metrics.rows.WithLabelValues("job_runs")))
}

func TestEveryTableReportsZeroFromTheStart(t *testing.T) {
	registry := prometheus.NewRegistry()
	NewMetrics(prometheus.WrapRegistererWith(prometheus.Labels{"runner": "SIN"}, registry), []string{"job_runs", "cron"})
	// 2 tables x 7 kinds of error, each present at 0 so that "no errors" is a line and not a gap.
	assert.Equal(t, 14, testutil.CollectAndCount(registry, "clickhouse_sync_errors_total"))
	assert.Equal(t, 2, testutil.CollectAndCount(registry, "clickhouse_sync_rows_total"))
	require.NoError(t, testutil.GatherAndCompare(registry, strings.NewReader(`
# HELP clickhouse_sync_rows_total Rows inserted into ClickHouse and acknowledged.
# TYPE clickhouse_sync_rows_total counter
clickhouse_sync_rows_total{runner="SIN",table="cron"} 0
clickhouse_sync_rows_total{runner="SIN",table="job_runs"} 0
`), "clickhouse_sync_rows_total"))
}
