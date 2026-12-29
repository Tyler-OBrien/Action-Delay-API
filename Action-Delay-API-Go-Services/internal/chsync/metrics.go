package chsync

import (
	"time"

	"github.com/prometheus/client_golang/prometheus"
)

// What can go wrong, as the "kind" label of clickhouse_sync_errors_total.
const (
	ErrState   = "state"   // the consumer's state could not be read
	ErrFetch   = "fetch"   // messages could not be fetched from NATS
	ErrColumns = "columns" // the table's columns could not be read from ClickHouse
	ErrDecode  = "decode"  // a message could not be read; it stays in the stream
	ErrInsert  = "insert"  // ClickHouse did not take a batch
	ErrRow     = "row"     // ClickHouse refused one row; it stays in the stream
	ErrAck     = "ack"     // a row went in but its message could not be acknowledged
)

var errorKinds = []string{ErrState, ErrFetch, ErrColumns, ErrDecode, ErrInsert, ErrRow, ErrAck}

// Metrics is what the workers report to Prometheus. A nil *Metrics records nothing.
type Metrics struct {
	rows          *prometheus.CounterVec
	batches       *prometheus.CounterVec
	repeats       *prometheus.CounterVec
	errors        *prometheus.CounterVec
	insertSeconds *prometheus.HistogramVec
	delaySeconds  *prometheus.HistogramVec
	lastFetch     *prometheus.GaugeVec
	lastInsert    *prometheus.GaugeVec
	pending       *prometheus.GaugeVec
	ackPending    *prometheus.GaugeVec
	redelivered   *prometheus.GaugeVec
}

// NewMetrics registers the metrics and creates every table's series, so that a table with no
// rows or no errors yet reports 0 instead of nothing.
func NewMetrics(registry prometheus.Registerer, tables []string) *Metrics {
	counter := func(name, help string, labels ...string) *prometheus.CounterVec {
		vec := prometheus.NewCounterVec(prometheus.CounterOpts{Name: name, Help: help}, labels)
		registry.MustRegister(vec)
		return vec
	}
	gauge := func(name, help string) *prometheus.GaugeVec {
		vec := prometheus.NewGaugeVec(prometheus.GaugeOpts{Name: name, Help: help}, []string{"table"})
		registry.MustRegister(vec)
		return vec
	}
	histogram := func(name, help string, buckets []float64) *prometheus.HistogramVec {
		vec := prometheus.NewHistogramVec(prometheus.HistogramOpts{Name: name, Help: help, Buckets: buckets}, []string{"table"})
		registry.MustRegister(vec)
		return vec
	}
	m := &Metrics{
		rows:    counter("clickhouse_sync_rows_total", "Rows inserted into ClickHouse and acknowledged.", "table"),
		batches: counter("clickhouse_sync_batches_total", "Fetches that inserted at least one row.", "table"),
		repeats: counter("clickhouse_sync_repeats_total", "Rows NATS delivered again although they were in ClickHouse already. They are left out.", "table"),
		errors:  counter("clickhouse_sync_errors_total", "Failures by kind: state, fetch, columns, decode, insert, row, ack.", "table", "kind"),
		insertSeconds: histogram("clickhouse_sync_insert_duration_seconds", "How long ClickHouse took to accept a batch.",
			[]float64{.005, .01, .025, .05, .1, .25, .5, 1, 2.5, 5, 10, 30}),
		delaySeconds: histogram("clickhouse_sync_row_delay_seconds", "Per batch: from Core publishing the oldest row to the row being in ClickHouse.",
			[]float64{.1, .25, .5, 1, 2.5, 5, 10, 30, 60, 300, 1800, 7200}),
		lastFetch:   gauge("clickhouse_sync_last_fetch_timestamp_seconds", "When the worker last got an answer from NATS, with or without rows. It moves every few seconds while the worker is alive."),
		lastInsert:  gauge("clickhouse_sync_last_insert_timestamp_seconds", "When rows were last inserted."),
		pending:     gauge("clickhouse_sync_consumer_pending", "Rows in the stream not yet delivered to this consumer."),
		ackPending:  gauge("clickhouse_sync_consumer_ack_pending", "Rows delivered and not yet acknowledged."),
		redelivered: gauge("clickhouse_sync_consumer_redelivered", "Rows delivered more than once and not yet acknowledged."),
	}
	for _, table := range tables {
		m.rows.WithLabelValues(table)
		m.batches.WithLabelValues(table)
		m.repeats.WithLabelValues(table)
		m.insertSeconds.WithLabelValues(table)
		m.delaySeconds.WithLabelValues(table)
		for _, kind := range errorKinds {
			m.errors.WithLabelValues(table, kind)
		}
	}
	return m
}

func (m *Metrics) failed(table, kind string) {
	if m != nil {
		m.errors.WithLabelValues(table, kind).Inc()
	}
}

func (m *Metrics) repeated(table string) {
	if m != nil {
		m.repeats.WithLabelValues(table).Inc()
	}
}

func (m *Metrics) state(table string, state ConsumerState) {
	if m != nil {
		m.pending.WithLabelValues(table).Set(float64(state.Pending))
		m.ackPending.WithLabelValues(table).Set(float64(state.AckPending))
		m.redelivered.WithLabelValues(table).Set(float64(state.Redelivered))
	}
}

func (m *Metrics) fetched(table string) {
	if m != nil {
		m.lastFetch.WithLabelValues(table).SetToCurrentTime()
	}
}

func (m *Metrics) insertTook(table string, took time.Duration) {
	if m != nil {
		m.insertSeconds.WithLabelValues(table).Observe(took.Seconds())
	}
}

// inserted records a batch's rows. oldest is when the oldest of them was published; zero if unknown.
func (m *Metrics) inserted(table string, rows int, oldest time.Time) {
	if m == nil || rows == 0 {
		return
	}
	m.rows.WithLabelValues(table).Add(float64(rows))
	m.batches.WithLabelValues(table).Inc()
	m.lastInsert.WithLabelValues(table).SetToCurrentTime()
	if !oldest.IsZero() {
		m.delaySeconds.WithLabelValues(table).Observe(max(time.Since(oldest).Seconds(), 0))
	}
}
