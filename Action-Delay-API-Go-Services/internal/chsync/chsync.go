// Package chsync copies rows from NATS JetStream into this host's ClickHouse. Core and the REST API
// publish every row on subject clickhouse.<table> of the NATS server next to them; every core host
// runs this service with a durable consumer per table and server, and inserts the rows locally.
//
// A message is acknowledged only after ClickHouse accepted its row, so a row that cannot be
// inserted is delivered again (after the consumer's ack wait, 20 or 30 seconds) until it can.
package chsync

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/klauspost/compress/zstd"

	"action-delay-services/internal/chhttp"
)

// Message is one JetStream message.
type Message interface {
	Data() []byte
	Ack() error
	// InProgress tells NATS that the row is still being worked on, so that its ack wait starts again.
	InProgress() error
	// ID is the id the sender gave the row; empty if it gave none.
	ID() string
	// Published is when the message was stored in the stream; zero if unknown.
	Published() time.Time
	// StreamOnly reports whether the sender wrote the row nowhere else (see StreamOnlyHeader).
	StreamOnly() bool
}

// StreamOnlyHeader is set on the rows of a program that leaves all writing to this service
// (ClickhouseOnlyThroughNATS in its settings). Other programs also write the row to one server's
// ClickHouse themselves, and that server must not insert it a second time.
const StreamOnlyHeader = "Stream-Only"

// ConsumerState is what the log line reports about the consumer. It is read every StateEvery, so
// the numbers in a log line can be that old.
type ConsumerState struct {
	AckPending  int
	Redelivered int
	Pending     uint64
}

// Consumer is a table's durable pull consumer. It keeps a pull open with NATS, so rows arrive as
// Core publishes them and wait in a small buffer until Next hands them out.
type Consumer interface {
	// Next waits up to wait for the next message. No message in that time, or before ctx ends, is
	// (nil, nil).
	Next(ctx context.Context, wait time.Duration) (Message, error)
	// Reset throws away the messages that have arrived but were not handed out yet. They were
	// not acknowledged, so NATS delivers them again after the consumer's ack wait.
	Reset()
	State(ctx context.Context) (ConsumerState, error)
}

// Database is the local ClickHouse.
type Database interface {
	// ColumnTypes returns a table's column types by column name.
	ColumnTypes(ctx context.Context, table string) (map[string]string, error)
	// Insert sends rows, one JSON object a line. A second insert with the same token does nothing,
	// if the table keeps tokens (non_replicated_deduplication_window).
	Insert(ctx context.Context, table string, rows []byte, token string) error
}

// Worker syncs one table.
type Worker struct {
	Logger   *slog.Logger
	Table    string
	Consumer Consumer
	Database Database
	Metrics  *Metrics // optional
	Stored   *Memory  // the rows that went in; shared by a table's workers

	BatchSize   int           // most rows in one insert
	FetchWait   time.Duration // how long to wait for a first row before looking again
	Linger      time.Duration // after the first row, how long to gather more for the same insert
	StaleAfter  time.Duration // a batch that took longer than this makes the waiting rows too old to trust
	StateEvery  time.Duration // how often the consumer's state is read
	ErrorPause  time.Duration // pause after a failed fetch
	RetryPause  time.Duration // pause before the same batch is sent to ClickHouse again; well under the ack wait
	SchemaReuse time.Duration // how long column types are reused

	columns     map[string]string
	columnsRead time.Time

	stateMu     sync.Mutex
	state       ConsumerState
	stateFailed bool
}

// NewWorker returns a Worker that inserts up to 5,000 rows at a time, five seconds after the first
// of them arrived, or at once when there are 5,000. Each insert makes ClickHouse write a piece in the
// table and in every table prepared from it, so fewer and larger ones cost less.
//
// StaleAfter must stay well under the consumer's ack wait (20 seconds on AMS, 30 on SIN): a row
// that waited in the buffer longer than the ack wait has been delivered a second time by NATS.
func NewWorker(logger *slog.Logger, table string, consumer Consumer, database Database) *Worker {
	return &Worker{Logger: logger, Table: table, Consumer: consumer, Database: database,
		Stored: NewMemory(rowsRemembered), BatchSize: 5000, FetchWait: 5 * time.Second, Linger: 5 * time.Second, StaleAfter: 10 * time.Second,
		StateEvery: 15 * time.Second, ErrorPause: time.Second, RetryPause: 3 * time.Second, SchemaReuse: 10 * time.Minute}
}

// StreamName is the JetStream stream for a table.
func StreamName(table string) string { return "clickhouse_" + table }

// Subject is the subject Core publishes a table's rows on.
func Subject(table string) string { return "clickhouse." + table }

// ConsumerName is this runner's durable consumer for a table.
func ConsumerName(table, runner string) string { return "clickhouse-" + table + "-" + runner }

var tableName = regexp.MustCompile(`^[A-Za-z0-9_]+$`)

// ValidTable reports whether a table name is safe to use in a statement and a subject.
func ValidTable(table string) bool { return tableName.MatchString(table) }

// Run fetches and inserts until ctx ends.
func (w *Worker) Run(ctx context.Context) {
	go w.watchState(ctx)
	for ctx.Err() == nil {
		if !w.RunOnce(ctx) {
			select {
			case <-ctx.Done():
			case <-time.After(w.ErrorPause):
			}
		}
	}
}

// watchState reads the consumer's state now and then, for the log line and the metrics. It runs
// beside the loop so that the loop never waits for it.
func (w *Worker) watchState(ctx context.Context) {
	ticker := time.NewTicker(w.StateEvery)
	defer ticker.Stop()
	for {
		w.RefreshState(ctx)
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

// RefreshState reads the consumer's state once. A failure keeps the last state that was read,
// and is logged when it starts and when it ends, not every time.
func (w *Worker) RefreshState(ctx context.Context) {
	state, err := w.Consumer.State(ctx)
	if ctx.Err() != nil {
		return
	}
	w.stateMu.Lock()
	wasFailing := w.stateFailed
	w.stateFailed = err != nil
	if err == nil {
		w.state = state
	}
	w.stateMu.Unlock()
	switch {
	case err != nil:
		w.Metrics.failed(w.Table, ErrState)
		if !wasFailing {
			w.Logger.Warn("Could not read the consumer's state", "stream", StreamName(w.Table), "error", err.Error())
		}
	default:
		w.Metrics.state(w.Table, state)
		if wasFailing {
			w.Logger.Info("The consumer's state can be read again", "stream", StreamName(w.Table))
		}
	}
}

// RunOnce waits for a row, gathers the rows that arrive just after it, inserts them and
// acknowledges them. It reports whether all of that worked.
func (w *Worker) RunOnce(ctx context.Context) bool {
	stream := StreamName(w.Table)
	first, err := w.Consumer.Next(ctx, w.FetchWait)
	if ctx.Err() != nil {
		return true
	}
	if err != nil {
		w.Metrics.failed(w.Table, ErrFetch)
		w.Logger.Error("Error processing NATS Events", "stream", stream, "error", err.Error())
		return false
	}
	w.Metrics.fetched(w.Table)
	if first == nil {
		return true
	}
	started := time.Now()
	messages := []Message{first}
	for deadline := started.Add(w.Linger); len(messages) < w.BatchSize; {
		wait := time.Until(deadline)
		if wait <= 0 {
			break
		}
		next, err := w.Consumer.Next(ctx, wait)
		if err != nil {
			// The rows already in hand are good: insert them, and let the next round report it.
			break
		}
		if next == nil {
			break
		}
		messages = append(messages, next)
	}
	// From here on a stop waits: an insert that is cut off may have gone in, and its rows would
	// come back and be stored twice.
	stopped := ctx.Done()
	ctx = context.WithoutCancel(ctx)
	columns, err := w.columnTypes(ctx)
	if err != nil {
		w.Metrics.failed(w.Table, ErrColumns)
		w.Logger.Error("Could not read the table's columns, nothing inserted", "stream", stream, "error", err.Error())
		return false
	}
	ok := true
	var lines [][]byte
	var decoded, repeats []Message
	batch := map[string]bool{}
	for _, message := range messages {
		if id := message.ID(); id != "" {
			if batch[id] || w.Stored.Has(id) {
				repeats = append(repeats, message)
				continue
			}
			batch[id] = true
		}
		line, err := Decode(message.Data(), w.Table, columns)
		if err != nil {
			// Left unacknowledged: it comes back, and a build that understands it can take it.
			w.Metrics.failed(w.Table, ErrDecode)
			w.Logger.Error("Could not read a message, it stays in the stream", "stream", stream, "error", err.Error())
			ok = false
			continue
		}
		lines = append(lines, line)
		decoded = append(decoded, message)
	}
	done := w.insert(ctx, stopped, lines, decoded)
	inserted := len(done)
	for _, message := range repeats {
		if w.Stored.Has(message.ID()) { // not if the first one was refused just now
			w.ack([]Message{message})
			w.Metrics.repeated(w.Table)
		}
	}
	if inserted != len(decoded) {
		ok = false
	}
	var oldest time.Time
	for _, message := range done {
		if published := message.Published(); !published.IsZero() && (oldest.IsZero() || published.Before(oldest)) {
			oldest = published
		}
	}
	w.Metrics.inserted(w.Table, inserted, oldest)
	took := time.Since(started)
	if took > w.StaleAfter || (inserted == 0 && len(decoded) > 0) {
		// Rows that arrived meanwhile have been waiting too long, or will be by the time ClickHouse
		// is back. NATS delivers them again once their ack wait is over, so the copies here go.
		w.Consumer.Reset()
	}
	w.stateMu.Lock()
	state := w.state
	w.stateMu.Unlock()
	if inserted > 0 || ok {
		// The text the log collector matches to drop the lines with nothing pending.
		w.Logger.Info(fmt.Sprintf("Handled %d messages for %s, in %dms. Ack pending: %d, NumRedelivered: %d, num pending: %d",
			inserted, stream, took.Milliseconds(), state.AckPending, state.Redelivered, state.Pending))
	}
	return ok
}

// insert sends the rows in one statement and acknowledges them. If ClickHouse refuses them it tries
// each half on its own, and so on, so that one bad row does not hold back the rest. It returns the
// messages whose rows went in.
func (w *Worker) insert(ctx context.Context, stopped <-chan struct{}, lines [][]byte, messages []Message) []Message {
	if len(lines) == 0 {
		return nil
	}
	err := w.send(ctx, stopped, lines, messages)
	switch {
	case err == nil:
		w.stored(messages)
		return messages
	case !refused(err):
		return nil
	case len(lines) == 1:
		w.Metrics.failed(w.Table, ErrRow)
		w.Logger.Error("Failure to write a row to Clickhouse, it stays in the stream", "table", w.Table,
			"row", strings.TrimSpace(string(lines[0])), "error", err.Error())
		return nil
	}
	w.columnsRead = time.Time{} // the table may have changed: read its columns again next time
	half := len(lines) / 2
	return slices.Concat(w.insert(ctx, stopped, lines[:half], messages[:half]), w.insert(ctx, stopped, lines[half:], messages[half:]))
}

// refused reports whether ClickHouse answered that it won't take the rows. Anything else means it
// is down, overloaded or not letting us in, and says nothing about whether the rows went in.
func refused(err error) bool {
	var answer *chhttp.StatusError
	return errors.As(err, &answer) && answer.Code < 500 && answer.Code != 401 && answer.Code != 403
}

// send inserts a batch. Without a clear answer it sends the same batch again until there is one, or
// until the service is stopped: ClickHouse knows it by its token, so it goes in once.
func (w *Worker) send(ctx context.Context, stopped <-chan struct{}, lines [][]byte, messages []Message) error {
	rows, token := bytes.Join(lines, nil), batchToken(messages)
	for {
		started := time.Now()
		err := w.Database.Insert(ctx, w.Table, rows, token)
		if err == nil {
			w.Metrics.insertTook(w.Table, time.Since(started))
			return nil
		}
		if refused(err) {
			if len(lines) > 1 {
				w.Metrics.failed(w.Table, ErrInsert)
				w.Logger.Error("Failure to write to Clickhouse", "table", w.Table, "rows", len(lines), "error", err.Error())
			}
			return err
		}
		w.Metrics.failed(w.Table, ErrInsert)
		w.Logger.Error("Failure to write to Clickhouse, trying again", "table", w.Table, "rows", len(lines), "error", err.Error())
		for _, message := range messages {
			_ = message.InProgress() // if this is lost they come back, and Stored knows them by then
		}
		select {
		case <-stopped:
			return err
		case <-time.After(w.RetryPause):
		}
	}
}

// batchToken names a batch by the rows in it.
func batchToken(messages []Message) string {
	hash := sha256.New()
	for _, message := range messages {
		if message.ID() == "" {
			return "" // ClickHouse then compares the rows themselves
		}
		hash.Write([]byte(message.ID() + "\n"))
	}
	return hex.EncodeToString(hash.Sum(nil))
}

// stored remembers rows that went in, and acknowledges them.
func (w *Worker) stored(messages []Message) {
	for _, message := range messages {
		if id := message.ID(); id != "" {
			w.Stored.Add(id)
		}
	}
	w.ack(messages)
}

func (w *Worker) ack(messages []Message) {
	for _, message := range messages {
		if err := message.Ack(); err != nil {
			// The row is in. If the ack is lost the message comes back, and Stored knows it.
			w.Metrics.failed(w.Table, ErrAck)
			w.Logger.Warn("Could not acknowledge a message", "table", w.Table, "error", err.Error())
		}
	}
}

func (w *Worker) columnTypes(ctx context.Context) (map[string]string, error) {
	if w.columns != nil && time.Since(w.columnsRead) < w.SchemaReuse {
		return w.columns, nil
	}
	columns, err := w.Database.ColumnTypes(ctx, w.Table)
	if err != nil {
		return nil, err
	}
	if len(columns) == 0 {
		return nil, fmt.Errorf("table %s has no columns here", w.Table)
	}
	w.columns, w.columnsRead = columns, time.Now()
	return columns, nil
}

var zstdMagic = []byte{0x28, 0xb5, 0x2f, 0xfd}

var zstdReader = func() *zstd.Decoder {
	decoder, err := zstd.NewReader(nil, zstd.WithDecoderConcurrency(0), zstd.WithDecoderMaxMemory(64<<20))
	if err != nil {
		panic(err)
	}
	return decoder
}()

// Decode turns a message into one line of JSONEachRow for its table. Core sends
// {"TableName": "...", "Data": {column: value, ...}} compressed with zstd.
//
// ClickHouse converts the values itself, with two exceptions it refuses. A number with a fraction
// for an integer column (yabs_results sends "freq": 2549.998 for a UInt32) is rounded here, to the
// nearest whole number with halves going to the even one, as .NET's Convert did. A negative number
// for an unsigned column wraps around, as Core's own writes do: colo_id is -1 without a data
// center, and the US server's column is a UInt32.
func Decode(data []byte, table string, columns map[string]string) ([]byte, error) {
	if bytes.HasPrefix(data, zstdMagic) {
		plain, err := zstdReader.DecodeAll(data, nil)
		if err != nil {
			return nil, fmt.Errorf("zstd: %w", err)
		}
		data = plain
	}
	var envelope struct {
		TableName string
		Data      json.RawMessage
	}
	if err := json.Unmarshal(data, &envelope); err != nil {
		return nil, fmt.Errorf("json: %w", err)
	}
	if envelope.TableName != table {
		return nil, fmt.Errorf("message is for table %q, this stream is for %q", envelope.TableName, table)
	}
	var row map[string]json.RawMessage
	if err := json.Unmarshal(envelope.Data, &row); err != nil || row == nil {
		return nil, errors.New("Data is not an object")
	}
	for name, value := range row {
		bits, unsigned := integerType(columns[name])
		if bits == 0 {
			continue
		}
		if rounded, changed := roundNumber(value); changed {
			value, row[name] = rounded, rounded
		}
		if unsigned {
			if wrapped, changed := wrapNegative(value, bits); changed {
				row[name] = wrapped
			}
		}
	}
	names := make([]string, 0, len(row))
	for name := range row {
		names = append(names, name)
	}
	sort.Strings(names)
	var line bytes.Buffer
	line.WriteByte('{')
	for i, name := range names {
		if i > 0 {
			line.WriteByte(',')
		}
		key, _ := json.Marshal(name)
		line.Write(key)
		line.WriteByte(':')
		line.Write(row[name])
	}
	line.WriteString("}\n")
	return line.Bytes(), nil
}

// integerType returns how many bits a ClickHouse integer type has and whether it is unsigned,
// looking through Nullable and LowCardinality. It is 0 for a type that is not an integer.
func integerType(columnType string) (bits int, unsigned bool) {
	for _, wrapper := range []string{"Nullable(", "LowCardinality("} {
		if inner, found := strings.CutPrefix(columnType, wrapper); found {
			return integerType(strings.TrimSuffix(inner, ")"))
		}
	}
	rest, unsigned := strings.CutPrefix(columnType, "UInt")
	if !unsigned {
		var signed bool
		if rest, signed = strings.CutPrefix(columnType, "Int"); !signed {
			return 0, false
		}
	}
	bits, err := strconv.Atoi(rest)
	if err != nil {
		return 0, false
	}
	return bits, unsigned
}

// wrapNegative rewrites a negative whole number as the one an unsigned column of up to 64 bits
// stores for it.
func wrapNegative(value json.RawMessage, bits int) (json.RawMessage, bool) {
	text := string(bytes.TrimSpace(value))
	if !strings.HasPrefix(text, "-") || bits > 64 {
		return value, false
	}
	number, err := strconv.ParseInt(text, 10, 64)
	if err != nil {
		return value, false
	}
	return json.RawMessage(strconv.FormatUint(uint64(number)<<(64-bits)>>(64-bits), 10)), true
}

// roundNumber rewrites a JSON number that has a fraction or an exponent as a whole number.
func roundNumber(value json.RawMessage) (json.RawMessage, bool) {
	text := string(bytes.TrimSpace(value))
	if !strings.ContainsAny(text, ".eE") || strings.HasPrefix(text, `"`) {
		return value, false
	}
	number, err := strconv.ParseFloat(text, 64)
	if err != nil || math.IsNaN(number) || math.IsInf(number, 0) {
		return value, false
	}
	rounded := math.RoundToEven(number)
	if rounded == 0 {
		rounded = 0 // not "-0", which an unsigned column refuses
	}
	return json.RawMessage(strconv.FormatFloat(rounded, 'f', 0, 64)), true
}
