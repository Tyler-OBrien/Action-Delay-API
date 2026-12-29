package chsync

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/klauspost/compress/zstd"
	"github.com/prometheus/client_golang/prometheus/testutil"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"action-delay-services/internal/chhttp"
)

// Messages captured from the live streams on 2026-12-12 (read with a stream lookup, no consumer).
const (
	jobRunsMessage = `{"TableName":"job_runs","Data":{"job_name":"pagerule","run_time":"2026-12-12T01:41:05.8911139Z","run_length":3263,"run_status":"Deployed","run_info":"","response_latency":300,"outcome":"deployed"}}`
	cronMessage    = `{"TableName":"cron","Data":{"source":"cron-personalacct2","timestamp":"2026-12-12T01:41:09.19Z","colo":"AMS","coloid":555,"machine":21}}`
	// Core leaves out fields that are zero: this row has no run_length.
	aiMessage   = `{"TableName":"job_runs_ai","Data":{"job_name":"@cf/meta/llama-guard-3-8b","run_time":"2026-12-12T01:41:33.6344884Z","run_status":"Success","average_response_latency":211,"average_binding_response_latency":173,"outcome":"deployed"}}`
	yabsMessage = `{"TableName":"yabs_results","Data":{"source":"workersbuilds","timestamp":"2026-12-12T01:41:45.818Z","colo":"IAD","cpumodel":"AMD EPYC 9684X 96-Core Processor","freq":2549.998,"ram":16818672,"geekbenchsingle":1562}}`
	wsMessage   = `{"TableName":"websocket_monitoring_minute","Data":{"location":"NRT","source":"Cloudflare-DurableObjects-Websocket-Free-enam","timestamp":"2026-12-12T01:40:00Z","connections":1,"medping":244.95,"p90ping":666.67}}`
)

// Column types as the live tables have them.
var (
	jobRunsColumns = map[string]string{"job_name": "LowCardinality(String)", "run_time": "DateTime", "run_length": "UInt64",
		"run_status": "LowCardinality(String)", "run_info": "LowCardinality(String)", "response_latency": "UInt32", "outcome": "LowCardinality(String)"}
	yabsColumns = map[string]string{"source": "LowCardinality(String)", "timestamp": "DateTime", "colo": "LowCardinality(String)",
		"cpumodel": "LowCardinality(String)", "freq": "UInt32", "ram": "UInt32", "geekbenchsingle": "UInt32"}
	wsColumns = map[string]string{"location": "LowCardinality(String)", "source": "LowCardinality(String)", "timestamp": "DateTime",
		"connections": "UInt16", "medping": "Float32", "p90ping": "Float32"}
)

var encoder, _ = zstd.NewWriter(nil)

// compressed is a message as Core sends it.
func compressed(message string) []byte { return encoder.EncodeAll([]byte(message), nil) }

func TestDecodeRealMessages(t *testing.T) {
	line, err := Decode(compressed(jobRunsMessage), "job_runs", jobRunsColumns)
	require.NoError(t, err)
	assert.Equal(t, `{"job_name":"pagerule","outcome":"deployed","response_latency":300,"run_info":"","run_length":3263,"run_status":"Deployed","run_time":"2026-12-12T01:41:05.8911139Z"}`+"\n", string(line))

	// ClickHouse refuses 2549.998 for a UInt32 ("Cannot parse input: expected ','"). .NET stored 2550.
	line, err = Decode(compressed(yabsMessage), "yabs_results", yabsColumns)
	require.NoError(t, err)
	assert.Contains(t, string(line), `"freq":2550,`)
	assert.Contains(t, string(line), `"ram":16818672`)
	assert.Contains(t, string(line), `"cpumodel":"AMD EPYC 9684X 96-Core Processor"`)

	// Fractions in Float32 columns are left exactly as sent.
	line, err = Decode(compressed(wsMessage), "websocket_monitoring_minute", wsColumns)
	require.NoError(t, err)
	assert.Contains(t, string(line), `"medping":244.95,"p90ping":666.67`)
	assert.Contains(t, string(line), `"connections":1,`)

	// A message that is not compressed is read too.
	line, err = Decode([]byte(cronMessage), "cron", map[string]string{"coloid": "UInt32", "machine": "UInt32"})
	require.NoError(t, err)
	assert.Equal(t, `{"colo":"AMS","coloid":555,"machine":21,"source":"cron-personalacct2","timestamp":"2026-12-12T01:41:09.19Z"}`+"\n", string(line))
}

func TestDecodeRoundsLikeDotNet(t *testing.T) {
	columns := map[string]string{"a": "UInt32", "b": "Int32", "c": "Nullable(Int64)", "d": "LowCardinality(UInt8)", "f": "Float32", "s": "String", "t": "DateTime"}
	for input, want := range map[string]string{
		`{"a":2549.998}`:                       `{"a":2550}`,
		`{"a":2.5}`:                            `{"a":2}`, // halves go to the even number
		`{"a":3.5}`:                            `{"a":4}`,
		`{"b":-1.5}`:                           `{"b":-2}`,
		`{"b":-0.4}`:                           `{"b":0}`,
		`{"c":1e3}`:                            `{"c":1000}`,
		`{"d":7.0}`:                            `{"d":7}`,
		`{"a":12}`:                             `{"a":12}`,
		`{"a":"2.5"}`:                          `{"a":"2.5"}`, // a string is ClickHouse's to judge
		`{"a":null}`:                           `{"a":null}`,
		`{"f":2.5}`:                            `{"f":2.5}`,
		`{"s":2.5}`:                            `{"s":2.5}`,
		`{"unknown":2.5}`:                      `{"unknown":2.5}`, // not a column: ClickHouse refuses the row, as .NET's client did
		`{"t":"2026-12-12T01:41:05.8911139Z"}`: `{"t":"2026-12-12T01:41:05.8911139Z"}`,
		`{}`:                                   `{}`,
	} {
		line, err := Decode([]byte(`{"TableName":"x","Data":`+input+`}`), "x", columns)
		require.NoError(t, err, input)
		assert.Equal(t, want+"\n", string(line), input)
	}
}

func TestDecodeRefusals(t *testing.T) {
	corrupt := compressed(jobRunsMessage)
	corrupt = corrupt[:len(corrupt)-5]
	for name, data := range map[string][]byte{
		"corrupt zstd":   corrupt,
		"not json":       []byte("hello"),
		"data is a list": []byte(`{"TableName":"job_runs","Data":[1,2]}`),
		"data is null":   []byte(`{"TableName":"job_runs","Data":null}`),
		"no data":        []byte(`{"TableName":"job_runs"}`),
		"other table":    []byte(cronMessage),
	} {
		_, err := Decode(data, "job_runs", jobRunsColumns)
		assert.Error(t, err, name)
	}
}

func TestIntegerType(t *testing.T) {
	type kind struct {
		bits     int
		unsigned bool
	}
	for columnType, want := range map[string]kind{
		"UInt8": {8, true}, "UInt32": {32, true}, "UInt64": {64, true}, "Int32": {32, false}, "Int64": {64, false},
		"Nullable(Int32)": {32, false}, "LowCardinality(UInt16)": {16, true}, "LowCardinality(Nullable(UInt8))": {8, true},
		"": {}, "Float32": {}, "String": {}, "LowCardinality(String)": {}, "DateTime": {}, "DateTime64(3)": {},
		"IntervalDay": {}, "Interval": {}, "UInt": {},
	} {
		bits, unsigned := integerType(columnType)
		assert.Equal(t, want.bits, bits, columnType)
		assert.Equal(t, want.unsigned, unsigned && bits > 0, columnType)
	}
}

// colo_id is -1 without a data center. The US server's column is a UInt32, the others' an Int32.
func TestDecodeWrapsNegativesForUnsignedColumns(t *testing.T) {
	for columnType, want := range map[string]string{
		"UInt32": "4294967295", "UInt64": "18446744073709551615", "LowCardinality(UInt8)": "255", "Int32": "-1", "UInt256": "-1", "String": "-1",
	} {
		line, err := Decode([]byte(`{"TableName":"t","Data":{"colo_id":-1}}`), "t", map[string]string{"colo_id": columnType})
		require.NoError(t, err)
		assert.Equal(t, `{"colo_id":`+want+"}\n", string(line), columnType)
	}
	line, err := Decode([]byte(`{"TableName":"t","Data":{"colo_id":665}}`), "t", map[string]string{"colo_id": "UInt32"})
	require.NoError(t, err)
	assert.Equal(t, "{\"colo_id\":665}\n", string(line))
}

type fakeMessage struct {
	inProgress *[]string
	data       []byte
	acked      *[]string
	name       string
	err        error
	published  time.Time
	twoWays    bool // the sender also wrote the row to ClickHouse itself
}

func (m fakeMessage) StreamOnly() bool { return !m.twoWays }

func (m fakeMessage) Published() time.Time { return m.published }

func (m fakeMessage) Data() []byte { return m.data }

func (m fakeMessage) ID() string { return m.name }

func (m fakeMessage) InProgress() error {
	if m.inProgress != nil {
		*m.inProgress = append(*m.inProgress, m.name)
	}
	return nil
}

func (m fakeMessage) Ack() error {
	*m.acked = append(*m.acked, m.name)
	return m.err
}

// fakeConsumer hands out messages the way the open pull does. Each inner slice of batches is a
// group of rows that arrive together, followed by a quiet moment.
type fakeConsumer struct {
	batches  [][]Message
	fetchErr error
	state    ConsumerState
	stateErr error
	delay    time.Duration // how long each row takes to arrive

	fetches    int // calls that waited for a first row or another one
	waits      []time.Duration
	resets     int
	stateReads int
}

func (f *fakeConsumer) Next(_ context.Context, wait time.Duration) (Message, error) {
	f.fetches++
	f.waits = append(f.waits, wait)
	if f.fetchErr != nil {
		return nil, f.fetchErr
	}
	if len(f.batches) == 0 {
		return nil, nil
	}
	if len(f.batches[0]) == 0 {
		f.batches = f.batches[1:] // the quiet moment after a group
		return nil, nil
	}
	if f.delay > 0 {
		if f.delay > wait {
			time.Sleep(wait)
			return nil, nil
		}
		time.Sleep(f.delay)
	}
	message := f.batches[0][0]
	f.batches[0] = f.batches[0][1:]
	return message, nil
}

func (f *fakeConsumer) Reset() { f.resets++ }

func (f *fakeConsumer) State(context.Context) (ConsumerState, error) {
	f.stateReads++
	return f.state, f.stateErr
}

type fakeDatabase struct {
	columns     map[string]string
	columnsErr  error
	columnReads int
	inserts     []string // table + "|" + body
	tokens      []string // of every attempt
	fail        func(body string) error
	events      *[]string
}

func (f *fakeDatabase) ColumnTypes(context.Context, string) (map[string]string, error) {
	f.columnReads++
	return f.columns, f.columnsErr
}

func (f *fakeDatabase) Insert(_ context.Context, table string, rows []byte, token string) error {
	f.tokens = append(f.tokens, token)
	if f.fail != nil {
		if err := f.fail(string(rows)); err != nil {
			return err
		}
	}
	f.inserts = append(f.inserts, table+"|"+string(rows))
	return nil
}

type fixture struct {
	worker     *Worker
	consumer   *fakeConsumer
	database   *fakeDatabase
	acked      []string
	inProgress []string
	logs       *bytes.Buffer
}

func newFixture(table string, columns map[string]string) *fixture {
	f := &fixture{consumer: &fakeConsumer{}, database: &fakeDatabase{columns: columns}, logs: &bytes.Buffer{}}
	f.worker = NewWorker(slog.New(slog.NewTextHandler(f.logs, nil)), table, f.consumer, f.database)
	f.worker.ErrorPause, f.worker.RetryPause = time.Millisecond, time.Millisecond
	return f
}

func (f *fixture) message(name, body string) Message {
	return fakeMessage{data: compressed(body), acked: &f.acked, inProgress: &f.inProgress, name: name}
}

func jobRun(job string) string {
	return `{"TableName":"job_runs","Data":{"job_name":"` + job + `","run_time":"2026-12-12T01:41:05Z","run_length":3263}}`
}

func TestBatchIsInsertedOnceThenAcknowledged(t *testing.T) {
	f := newFixture("job_runs", jobRunsColumns)
	f.consumer.batches = [][]Message{{f.message("1", jobRun("dns")), f.message("2", jobRun("waf")), f.message("3", jobRunsMessage)}}
	f.database.fail = func(string) error {
		assert.Empty(t, f.acked, "nothing is acknowledged before ClickHouse has the rows")
		return nil
	}
	assert.True(t, f.worker.RunOnce(context.Background()))
	require.Len(t, f.database.inserts, 1)
	assert.Equal(t, 3, strings.Count(f.database.inserts[0], "\n"))
	assert.True(t, strings.HasPrefix(f.database.inserts[0], `job_runs|{"job_name":"dns",`))
	assert.Equal(t, []string{"1", "2", "3"}, f.acked)
	// The log collector drops lines containing both of these on the host.
	assert.Regexp(t, `msg="Handled 3 messages for clickhouse_job_runs, in \d+ms\. Ack pending: 0, NumRedelivered: 0, num pending: 0"`, f.logs.String())
}

// On the US server Core's own write is already there: only rows sent nowhere else go in.
func TestStreamOnlyConsumerLeavesOutRowsWrittenTwoWays(t *testing.T) {
	f := newFixture("job_runs", map[string]string{"run_length": "UInt64"})
	twoWays := f.message("m1", jobRun("dns")).(fakeMessage)
	twoWays.twoWays = true
	f.consumer.batches = [][]Message{{twoWays, f.message("m2", jobRun("waf")), twoWays}}
	f.worker.Consumer = StreamOnlyConsumer{f.consumer}
	require.True(t, f.worker.RunOnce(t.Context()))
	require.Len(t, f.database.inserts, 1)
	assert.Equal(t, 1, strings.Count(f.database.inserts[0], "job_name"))
	assert.Contains(t, f.database.inserts[0], "waf")
	assert.Equal(t, []string{"m1", "m1", "m2"}, f.acked, "all of them are done")
}

// An insert that is cut off may have gone in, and its rows would come back.
func TestAStopWaitsForTheInsert(t *testing.T) {
	f := newFixture("job_runs", map[string]string{"run_length": "UInt64"})
	f.consumer.batches = [][]Message{{f.message("m1", jobRun("dns"))}}
	ctx, stop := context.WithCancel(t.Context())
	f.worker.Database = stoppedDuringInsert{f.database, stop, t}
	require.True(t, f.worker.RunOnce(ctx))
	assert.Equal(t, []string{"m1"}, f.acked)
}

type stoppedDuringInsert struct {
	*fakeDatabase
	stop context.CancelFunc
	t    *testing.T
}

func (d stoppedDuringInsert) Insert(ctx context.Context, table string, rows []byte, token string) error {
	d.stop()
	assert.NoError(d.t, ctx.Err(), "the insert must not notice the stop")
	return d.fakeDatabase.Insert(ctx, table, rows, token)
}

func TestLogLineReportsTheBacklog(t *testing.T) {
	f := newFixture("job_runs", jobRunsColumns)
	f.consumer.state = ConsumerState{AckPending: 8, Redelivered: 2, Pending: 1500}
	f.worker.RefreshState(context.Background())
	f.consumer.batches = [][]Message{{f.message("1", jobRun("dns"))}}
	assert.True(t, f.worker.RunOnce(context.Background()))
	assert.Contains(t, f.logs.String(), "Handled 1 messages for clickhouse_job_runs, in ")
	assert.Contains(t, f.logs.String(), "Ack pending: 8, NumRedelivered: 2, num pending: 1500")
}

func TestNoMessagesDoesNothing(t *testing.T) {
	f := newFixture("job_runs", jobRunsColumns)
	assert.True(t, f.worker.RunOnce(context.Background()))
	assert.Empty(t, f.database.inserts)
	assert.Zero(t, f.database.columnReads)
	assert.Empty(t, f.logs.String())
}

// nl's journal has two ClickHouse connection errors in 14 days.
// While ClickHouse gives no clear answer the rows may have gone in, so the same batch is sent again
// under the same token, and NATS is told to wait.
func TestTheSameBatchIsSentAgainUntilClickHouseAnswers(t *testing.T) {
	for name, failure := range map[string]error{
		"refused":    errors.New("clickhouse: dial tcp 127.0.0.1:8123: connect: connection refused"),
		"overloaded": &chhttp.StatusError{Code: 500, Message: "Code: 241. DB::Exception: Memory limit exceeded"},
		"locked out": &chhttp.StatusError{Code: 403, Message: "Code: 516. Authentication failed"},
	} {
		f := newFixture("job_runs", jobRunsColumns)
		f.consumer.batches = [][]Message{{f.message("1", jobRun("dns")), f.message("2", jobRun("waf"))}}
		attempts := 0
		f.database.fail = func(string) error {
			assert.Empty(t, f.acked, name)
			if attempts++; attempts < 3 {
				return failure
			}
			return nil
		}
		assert.True(t, f.worker.RunOnce(context.Background()), name)
		assert.Equal(t, 3, attempts, "%s: no row-by-row attempts when the whole server is the problem", name)
		require.Len(t, f.database.tokens, 3, name)
		assert.NotEmpty(t, f.database.tokens[0], name)
		assert.Equal(t, f.database.tokens[0], f.database.tokens[1], name)
		assert.Equal(t, f.database.tokens[0], f.database.tokens[2], name)
		assert.Equal(t, []string{"1", "2", "1", "2"}, f.inProgress, name)
		assert.Equal(t, []string{"1", "2"}, f.acked, name)
		assert.Contains(t, f.logs.String(), `level=ERROR msg="Failure to write to Clickhouse, trying again" table=job_runs rows=2`, name)
	}
}

func TestAStopEndsTheRetriesAndAcknowledgesNothing(t *testing.T) {
	f := newFixture("job_runs", jobRunsColumns)
	f.worker.RetryPause = time.Minute
	f.consumer.batches = [][]Message{{f.message("1", jobRun("dns")), f.message("2", jobRun("waf"))}}
	ctx, stop := context.WithCancel(context.Background())
	f.database.fail = func(string) error { stop(); return errors.New("connection refused") }
	assert.False(t, f.worker.RunOnce(ctx))
	assert.Len(t, f.database.tokens, 1)
	assert.Empty(t, f.acked)
	assert.NotContains(t, f.logs.String(), "Handled")
}

// NATS delivers a row again when its acknowledgement was lost.
func TestARowDeliveredAgainIsNotInsertedAgain(t *testing.T) {
	f := newFixture("job_runs", jobRunsColumns)
	withMetrics(f)
	dns, waf, worker := f.message("1", jobRun("dns")), f.message("2", jobRun("waf")), f.message("3", jobRun("worker"))
	f.consumer.batches = [][]Message{{dns, waf}, {waf, worker, worker}}
	require.True(t, f.worker.RunOnce(context.Background()))
	require.True(t, f.worker.RunOnce(context.Background()))
	require.Len(t, f.database.inserts, 2)
	assert.NotContains(t, f.database.inserts[1], "waf")
	assert.Equal(t, 1, strings.Count(f.database.inserts[1], "worker"))
	assert.Equal(t, []string{"1", "2", "3", "2", "3"}, f.acked, "repeats are done too")
	assert.Equal(t, 2.0, testutil.ToFloat64(f.worker.Metrics.repeats.WithLabelValues("job_runs")))

	// A row ClickHouse refused is not in, so its copy stays in the stream as well.
	f = newFixture("job_runs", jobRunsColumns)
	bad := f.message("bad", jobRun("refused"))
	f.consumer.batches = [][]Message{{bad, bad}}
	f.database.fail = func(string) error { return &chhttp.StatusError{Code: 400, Message: "Cannot parse input"} }
	require.False(t, f.worker.RunOnce(context.Background()))
	assert.Empty(t, f.acked)
}

func TestOneBadRowInALargeBatchTakesFewInserts(t *testing.T) {
	f := newFixture("job_runs", jobRunsColumns)
	var rows []Message
	for i := range 1000 {
		job := "dns"
		if i == 700 {
			job = "refused"
		}
		rows = append(rows, f.message(strconv.Itoa(i), jobRun(job)))
	}
	f.consumer.batches = [][]Message{rows}
	f.database.fail = func(body string) error {
		if strings.Contains(body, "refused") {
			return &chhttp.StatusError{Code: 400, Message: "Cannot parse input"}
		}
		return nil
	}
	require.False(t, f.worker.RunOnce(context.Background()))
	assert.Len(t, f.acked, 999)
	assert.NotContains(t, f.acked, "700")
	assert.Less(t, len(f.database.tokens), 25)
}

func TestMemoryForgetsTheOldestHalf(t *testing.T) {
	m := NewMemory(4)
	for _, id := range []string{"a", "b", "c", "d"} {
		m.Add(id)
	}
	assert.True(t, m.Has("a") && m.Has("d"))
	m.Add("e")
	assert.False(t, m.Has("a") || m.Has("b"))
	assert.True(t, m.Has("c") && m.Has("d") && m.Has("e"))
}

func TestOneRefusedRowDoesNotHoldBackTheOthers(t *testing.T) {
	f := newFixture("yabs_results", yabsColumns)
	bad := `{"TableName":"yabs_results","Data":{"source":"pages","newcolumn":5}}`
	f.consumer.batches = [][]Message{{
		f.message("1", yabsMessage), f.message("bad", bad), f.message("3", yabsMessage),
	}}
	f.database.fail = func(body string) error {
		if strings.Contains(body, "newcolumn") {
			return &chhttp.StatusError{Code: 400, Message: "Code: 117. DB::Exception: Unknown field found while parsing JSONEachRow format: newcolumn"}
		}
		return nil
	}
	assert.False(t, f.worker.RunOnce(context.Background()))
	assert.Equal(t, []string{"1", "3"}, f.acked, "the refused row stays in the stream")
	require.Len(t, f.database.inserts, 2)
	assert.Contains(t, f.logs.String(), "Failure to write a row to Clickhouse, it stays in the stream")
	assert.Contains(t, f.logs.String(), "Handled 2 messages for clickhouse_yabs_results")

	// The table may have gained the column since: its types are read again for the next batch.
	reads := f.database.columnReads
	f.consumer.batches = [][]Message{{f.message("4", yabsMessage)}}
	f.database.fail = nil
	assert.True(t, f.worker.RunOnce(context.Background()))
	assert.Equal(t, reads+1, f.database.columnReads)
}

func TestSingleRefusedRowIsNotRetriedInTheSameRound(t *testing.T) {
	f := newFixture("job_runs", jobRunsColumns)
	f.consumer.batches = [][]Message{{f.message("1", jobRun("dns"))}}
	attempts := 0
	f.database.fail = func(string) error { attempts++; return &chhttp.StatusError{Code: 400, Message: "bad"} }
	assert.False(t, f.worker.RunOnce(context.Background()))
	assert.Equal(t, 1, attempts)
	assert.Empty(t, f.acked)
}

func TestUnreadableMessageStaysAndTheRestGoIn(t *testing.T) {
	f := newFixture("job_runs", jobRunsColumns)
	f.consumer.batches = [][]Message{{
		f.message("1", jobRun("dns")),
		fakeMessage{data: []byte{0x28, 0xb5, 0x2f, 0xfd, 0xff, 0xff}, acked: &f.acked, name: "garbage"},
		f.message("other-table", cronMessage),
		f.message("4", jobRun("waf")),
	}}
	assert.False(t, f.worker.RunOnce(context.Background()))
	assert.Equal(t, []string{"1", "4"}, f.acked)
	assert.Equal(t, 2, strings.Count(f.logs.String(), "Could not read a message, it stays in the stream"))
}

func TestColumnTypesAreReusedAndRequired(t *testing.T) {
	f := newFixture("job_runs", jobRunsColumns)
	for i := range 3 {
		f.consumer.batches = [][]Message{{f.message(string(rune('a'+i)), jobRun("dns"))}}
		require.True(t, f.worker.RunOnce(context.Background()))
	}
	assert.Equal(t, 1, f.database.columnReads)

	// A table that is missing here: nothing is inserted or acknowledged.
	f = newFixture("job_runs", map[string]string{})
	f.consumer.batches = [][]Message{{f.message("1", jobRun("dns"))}}
	assert.False(t, f.worker.RunOnce(context.Background()))
	assert.Empty(t, f.acked)
	assert.Contains(t, f.logs.String(), "table job_runs has no columns here")
}

func TestFetchErrorIsLoggedAndRetried(t *testing.T) {
	f := newFixture("job_runs", jobRunsColumns)
	f.consumer.fetchErr = errors.New("nats: no responders available for request")
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Millisecond)
	defer cancel()
	f.worker.Run(ctx)
	assert.Greater(t, f.consumer.fetches, 2)
	assert.Contains(t, f.logs.String(), `msg="Error processing NATS Events" stream=clickhouse_job_runs`)
	assert.Empty(t, f.database.inserts)
}

func TestLostAckIsOnlyAWarning(t *testing.T) {
	f := newFixture("job_runs", jobRunsColumns)
	f.consumer.batches = [][]Message{{fakeMessage{data: compressed(jobRun("dns")), acked: &f.acked, name: "1", err: errors.New("nats: connection closed")}}}
	assert.True(t, f.worker.RunOnce(context.Background()))
	assert.Len(t, f.database.inserts, 1)
	assert.Contains(t, f.logs.String(), "level=WARN")
}

func TestNames(t *testing.T) {
	// The names the .NET service used: the Go service must find the same stream and consumer.
	assert.Equal(t, "clickhouse_job_runs_locations", StreamName("job_runs_locations"))
	assert.Equal(t, "clickhouse.job_runs_locations", Subject("job_runs_locations"))
	assert.Equal(t, "clickhouse-job_runs_locations-SIN", ConsumerName("job_runs_locations", "SIN"))
	assert.True(t, ValidTable("websocket_monitoring_minute"))
	for _, bad := range []string{"", "a b", "a;drop", "a.b", "a`b", "a>"} {
		assert.False(t, ValidTable(bad), bad)
	}
}

func TestRowsThatArriveTogetherGoInTogether(t *testing.T) {
	f := newFixture("job_runs", jobRunsColumns)
	f.consumer.batches = [][]Message{
		{f.message("1", jobRun("dns")), f.message("2", jobRun("waf"))},
		{f.message("3", jobRun("cache"))},
	}
	require.True(t, f.worker.RunOnce(context.Background()))
	require.Len(t, f.database.inserts, 1)
	assert.Equal(t, []string{"1", "2"}, f.acked)
	// The first row is waited for patiently; the rows after it only for what is left of the linger.
	require.Len(t, f.consumer.waits, 3)
	assert.Equal(t, f.worker.FetchWait, f.consumer.waits[0])
	for _, wait := range f.consumer.waits[1:] {
		assert.Greater(t, wait, time.Duration(0))
		assert.LessOrEqual(t, wait, f.worker.Linger)
	}

	require.True(t, f.worker.RunOnce(context.Background()))
	assert.Equal(t, []string{"1", "2", "3"}, f.acked)
	assert.Len(t, f.database.inserts, 2)
}

func TestABurstIsCutIntoFullBatches(t *testing.T) {
	f := newFixture("job_runs", jobRunsColumns)
	f.worker.BatchSize = 500
	var burst []Message
	for i := range 1200 {
		burst = append(burst, f.message(strconv.Itoa(i), jobRun("dns")))
	}
	f.consumer.batches = [][]Message{burst}
	for range 3 {
		require.True(t, f.worker.RunOnce(context.Background()))
	}
	require.Len(t, f.database.inserts, 3)
	assert.Equal(t, 500, strings.Count(f.database.inserts[0], "\n"))
	assert.Equal(t, 500, strings.Count(f.database.inserts[1], "\n"))
	assert.Equal(t, 200, strings.Count(f.database.inserts[2], "\n"))
	require.Len(t, f.acked, 1200)
	assert.Equal(t, "0", f.acked[0])
	assert.Equal(t, "1199", f.acked[1199], "in the order they arrived")
	assert.Zero(t, f.consumer.resets)
}

func TestSlowTrickleIsNotWaitedFor(t *testing.T) {
	// Rows 40 ms apart: the insert goes out a linger after the first one, it does not wait for
	// a full batch (the old service waited for 500 rows or 5 seconds).
	f := newFixture("job_runs", jobRunsColumns)
	f.worker.Linger = 100 * time.Millisecond
	f.consumer.delay = 40 * time.Millisecond
	var rows []Message
	for i := range 10 {
		rows = append(rows, f.message(strconv.Itoa(i), jobRun("dns")))
	}
	f.consumer.batches = [][]Message{rows}
	started := time.Now()
	require.True(t, f.worker.RunOnce(context.Background()))
	assert.Less(t, time.Since(started), time.Second)
	first := len(f.acked)
	assert.GreaterOrEqual(t, first, 2)
	assert.Less(t, first, 10)
	for len(f.acked) < 10 {
		require.True(t, f.worker.RunOnce(context.Background()))
	}
	assert.Equal(t, []string{"0", "1", "2", "3", "4", "5", "6", "7", "8", "9"}, f.acked)
}

func TestWaitingRowsAreDroppedWhenTheyMayBeStale(t *testing.T) {
	// A row left waiting past the consumer's ack wait is delivered again by NATS. Inserting the
	// waiting copy too would duplicate it, so the buffer is thrown away instead.
	slow := newFixture("job_runs", jobRunsColumns)
	slow.worker.StaleAfter = 20 * time.Millisecond
	slow.consumer.batches = [][]Message{{slow.message("1", jobRun("dns"))}}
	slow.database.fail = func(string) error { time.Sleep(40 * time.Millisecond); return nil }
	require.True(t, slow.worker.RunOnce(context.Background()))
	assert.Equal(t, []string{"1"}, slow.acked, "the slow batch itself still counts")
	assert.Equal(t, 1, slow.consumer.resets)

	down := newFixture("job_runs", jobRunsColumns)
	down.consumer.batches = [][]Message{{down.message("1", jobRun("dns")), down.message("2", jobRun("waf"))}}
	ctx, stop := context.WithCancel(context.Background())
	down.database.fail = func(string) error { stop(); return errors.New("connection refused") }
	require.False(t, down.worker.RunOnce(ctx))
	assert.Equal(t, 1, down.consumer.resets)

	// One unreadable message does not make its neighbours stale.
	odd := newFixture("job_runs", jobRunsColumns)
	odd.consumer.batches = [][]Message{{odd.message("1", jobRun("dns")), odd.message("other", cronMessage)}}
	require.False(t, odd.worker.RunOnce(context.Background()))
	assert.Equal(t, []string{"1"}, odd.acked)
	assert.Zero(t, odd.consumer.resets)

	// Nor does a quiet table.
	quiet := newFixture("job_runs", jobRunsColumns)
	require.True(t, quiet.worker.RunOnce(context.Background()))
	assert.Zero(t, quiet.consumer.resets)
}

func TestErrorWhileGatheringStillInsertsWhatArrived(t *testing.T) {
	f := newFixture("job_runs", jobRunsColumns)
	failing := &failAfter{fakeConsumer: f.consumer, after: 2}
	f.worker.Consumer = failing
	f.consumer.batches = [][]Message{{f.message("1", jobRun("dns")), f.message("2", jobRun("waf")), f.message("3", jobRun("cache"))}}
	require.True(t, f.worker.RunOnce(context.Background()))
	assert.Equal(t, []string{"1", "2"}, f.acked)
}

// failAfter fails every call to Next after the first `after`.
type failAfter struct {
	*fakeConsumer
	after int
}

func (f *failAfter) Next(ctx context.Context, wait time.Duration) (Message, error) {
	if f.after == 0 {
		return nil, errors.New("nats: connection closed")
	}
	f.after--
	return f.fakeConsumer.Next(ctx, wait)
}

func TestStateIsReadBesideTheLoop(t *testing.T) {
	f := newFixture("job_runs", jobRunsColumns)
	f.consumer.batches = [][]Message{{f.message("1", jobRun("dns"))}, {f.message("2", jobRun("waf"))}}
	require.True(t, f.worker.RunOnce(context.Background()))
	require.True(t, f.worker.RunOnce(context.Background()))
	assert.Zero(t, f.consumer.stateReads, "inserting rows does not ask NATS for the consumer's state")
	assert.Contains(t, f.logs.String(), "Ack pending: 0, NumRedelivered: 0, num pending: 0")

	// A failed read keeps the last numbers, and is logged when it starts and ends, not each time.
	f.consumer.state = ConsumerState{Pending: 42}
	f.worker.RefreshState(context.Background())
	f.consumer.stateErr = errors.New("nats: timeout")
	f.worker.RefreshState(context.Background())
	f.worker.RefreshState(context.Background())
	f.worker.RefreshState(context.Background())
	assert.Equal(t, 1, strings.Count(f.logs.String(), "Could not read the consumer's state"))
	f.consumer.batches = [][]Message{{f.message("3", jobRun("dns"))}}
	require.True(t, f.worker.RunOnce(context.Background()))
	assert.Contains(t, f.logs.String(), "num pending: 42")
	f.consumer.stateErr = nil
	f.worker.RefreshState(context.Background())
	assert.Equal(t, 1, strings.Count(f.logs.String(), "The consumer's state can be read again"))
}

func TestRunReadsStateOnItsOwnSchedule(t *testing.T) {
	f := newFixture("job_runs", jobRunsColumns)
	f.worker.StateEvery = 10 * time.Millisecond
	f.worker.FetchWait = time.Millisecond
	f.consumer.delay = time.Millisecond
	states := &countingState{fakeConsumer: f.consumer}
	f.worker.Consumer = states
	ctx, cancel := context.WithTimeout(context.Background(), 80*time.Millisecond)
	defer cancel()
	f.worker.Run(ctx)
	reads := states.reads.Load()
	assert.GreaterOrEqual(t, reads, int64(3))
	assert.LessOrEqual(t, reads, int64(12))
}

// countingState counts State calls safely: Run reads the state from another goroutine.
type countingState struct {
	*fakeConsumer
	reads atomic.Int64
}

func (c *countingState) State(context.Context) (ConsumerState, error) {
	c.reads.Add(1)
	return ConsumerState{}, nil
}
