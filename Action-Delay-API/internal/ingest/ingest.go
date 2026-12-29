// Package ingest writes what other programs send to this API: rows for ClickHouse, and results of
// jobs that run elsewhere. Rows are also published to NATS, from where the other servers copy them.
package ingest

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"maps"
	"math"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/klauspost/compress/zstd"
	"github.com/nats-io/nats.go"
	"github.com/nats-io/nats.go/jetstream"

	"action-delay-api/internal/clickhouse"
	"action-delay-api/internal/db"
	"action-delay-api/internal/names"
)

const publishTimeout = 10 * time.Second

// Errors that are the sender's fault.
var (
	ErrTable  = errors.New("Invalid InputType")
	ErrColumn = errors.New("Invalid column name")
)

// Writer writes to ClickHouse, Postgres and NATS.
type Writer struct {
	db         *db.Queries
	clickhouse *clickhouse.Client
	names      *names.Cache
	nats       jetstream.JetStream // nil when rows are not published
	streamOnly bool                // rows are only published, never inserted from here
}

// NewWriter returns a Writer. Without a NATS connection the rows stay on this server. With
// streamOnly they are only published, for clickhouse-sync to insert.
func NewWriter(queries *db.Queries, ch *clickhouse.Client, cache *names.Cache, connection *nats.Conn, streamOnly bool) (*Writer, error) {
	w := &Writer{db: queries, clickhouse: ch, names: cache, streamOnly: streamOnly}
	if connection != nil {
		js, err := jetstream.New(connection)
		if err != nil {
			return nil, err
		}
		w.nats = js
	}
	return w, nil
}

// Row is one row and the table it goes to.
type Row struct {
	Table string          `json:"inputType"`
	Data  json.RawMessage `json:"data"`
}

// The table and the columns become part of a query, so only plain names are allowed, and never
// the tables that hold our own results.
var identifier = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]{0,63}$`)

func allowedTable(table string) bool {
	lower := strings.ToLower(table)
	return identifier.MatchString(table) && !strings.HasPrefix(lower, "job_runs") && !strings.HasPrefix(lower, "api_errors")
}

// Rows writes rows, or none of them when one is refused.
func (w *Writer) Rows(ctx context.Context, rows []Row) error {
	var tables []string // in the order they first appear
	byTable := map[string][]map[string]json.RawMessage{}
	for _, row := range rows {
		if !allowedTable(row.Table) {
			return ErrTable
		}
		var values map[string]json.RawMessage
		if json.Unmarshal(row.Data, &values) != nil || values == nil {
			slog.WarnContext(ctx, "Skipped a row that is not an object", "table", row.Table)
			continue
		}
		for column := range values {
			if !identifier.MatchString(column) {
				return fmt.Errorf("%w for %s", ErrColumn, row.Table)
			}
		}
		if byTable[row.Table] == nil {
			tables = append(tables, row.Table)
		}
		byTable[row.Table] = append(byTable[row.Table], values)
	}
	for _, table := range tables {
		if err := w.insert(ctx, table, byTable[table]); err != nil {
			return err
		}
	}
	return nil
}

func (w *Writer) insert(ctx context.Context, table string, rows []map[string]json.RawMessage) error {
	types, err := w.clickhouse.ColumnTypes(ctx, table)
	if err != nil {
		if !w.streamOnly {
			return err
		}
		slog.WarnContext(ctx, "Took in rows without checking their columns", "table", table, "error", err)
	}
	encoded := make([][]byte, len(rows))
	for i, row := range rows {
		for column, value := range row {
			// Once published, a row ClickHouse refuses would be tried again forever.
			if w.streamOnly && err == nil && types[column] == "" {
				return fmt.Errorf("table %s has no column %s", table, column)
			}
			// ClickHouse refuses a fraction for an integer. .NET rounded it.
			if isInteger(types[column]) {
				row[column] = round(value)
			}
		}
		line, err := json.Marshal(row)
		if err != nil {
			return err
		}
		encoded[i] = line
	}
	return w.store(ctx, table, encoded)
}

// store writes rows to this server's ClickHouse and hands them to the other servers, or leaves
// both to clickhouse-sync.
func (w *Writer) store(ctx context.Context, table string, rows [][]byte) error {
	if w.streamOnly {
		return w.publish(ctx, table, rows)
	}
	if err := w.clickhouse.Insert(ctx, table, rows); err != nil {
		return err
	}
	if w.nats == nil {
		return nil
	}
	// The rows are saved here, and an error would make the sender send them again.
	if err := w.publish(ctx, table, rows); err != nil {
		slog.ErrorContext(ctx, "Could not publish rows", "table", table, "error", err)
	}
	return nil
}

// publish hands rows to clickhouse-sync, and returns once JetStream has stored all of them. They
// are sent together, because the NATS server can be on another continent.
func (w *Writer) publish(ctx context.Context, table string, rows [][]byte) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), publishTimeout)
	defer cancel()
	header := nats.Header{"Comp": {"1"}}
	if w.streamOnly {
		header["Stream-Only"] = []string{"1"} // see clickhouse-sync's StreamOnlyHeader
	}
	answers := make([]jetstream.PubAckFuture, len(rows))
	sent := map[string]int{}
	for i, row := range rows {
		payload, err := json.Marshal(struct {
			TableName string
			Data      json.RawMessage
		}{table, row})
		if err != nil {
			return err
		}
		message := &nats.Msg{Subject: "clickhouse." + table, Header: maps.Clone(header), Data: encoder.EncodeAll(payload, nil)}
		if answers[i], err = w.nats.PublishMsgAsync(message, jetstream.WithMsgID(rowID(table, row, sent))); err != nil {
			return fmt.Errorf("publish to %s: %w", message.Subject, err)
		}
	}
	for _, answer := range answers {
		select {
		case <-answer.Ok():
		case err := <-answer.Err():
			return fmt.Errorf("publish to clickhouse.%s: %w", table, err)
		case <-ctx.Done():
			return fmt.Errorf("publish to clickhouse.%s: %w", table, ctx.Err())
		}
	}
	return nil
}

// rowID names a row by what is in it. A sender that did not get our answer posts its rows again, and
// NATS (for two minutes) and clickhouse-sync (for the last 25,000 rows or more) leave out an id they
// know. sent counts the equal rows of one post, which are all kept.
func rowID(table string, row []byte, sent map[string]int) string {
	hash := sha256.Sum256(append([]byte(table+"\n"), row...))
	id := hex.EncodeToString(hash[:16])
	sent[id]++
	return id + "-" + strconv.Itoa(sent[id])
}

var encoder = func() *zstd.Encoder {
	encoder, err := zstd.NewWriter(nil)
	if err != nil {
		panic(err)
	}
	return encoder
}()

// Result is a run of a job that another program measured.
type Result struct {
	JobName         string     `json:"jobName"`
	InternalJobName string     `json:"internalJobName"`
	RunTime         *time.Time `json:"runTime"`
	RunLengthMs     uint64     `json:"runLengthMs"`
	RunStatus       string     `json:"runStatus"`
	// The run length becomes the time since the job's last run.
	CalculateRunLengthFromLastTime bool   `json:"calculateRunLengthFromLastTime"`
	APIResponseLatency             uint32 `json:"apiResponseLatency"`
}

// Result saves a run and makes it the job's current one.
func (w *Writer) Result(ctx context.Context, result Result) error {
	runTime := result.RunTime.UTC()
	if known, ok := w.names.Job(result.InternalJobName); ok && strings.EqualFold(known.Name, result.InternalJobName) {
		result.InternalJobName = known.Name // a second spelling would become a second job
	}
	if result.CalculateRunLengthFromLastTime {
		job, err := w.db.Job(ctx, result.InternalJobName)
		if err != nil && !db.NotFound(err) {
			return err
		}
		if last := job.CurrentRunTime; last != nil && runTime.After(*last) {
			result.RunLengthMs = uint64(runTime.Sub(*last).Milliseconds())
		}
	}
	outcome := "unknown"
	if result.RunStatus == "Deployed" {
		outcome = "deployed"
	}
	row, err := json.Marshal(map[string]any{
		"job_name":         result.InternalJobName,
		"run_time":         runTime,
		"run_length":       result.RunLengthMs,
		"run_status":       result.RunStatus,
		"run_info":         "",
		"response_latency": result.APIResponseLatency,
		"outcome":          outcome,
	})
	if err != nil {
		return err
	}
	if err := w.store(ctx, "job_runs", [][]byte{row}); err != nil {
		return err
	}
	return w.db.SaveJobResult(ctx, db.SaveJobResultParams{
		InternalJobName: result.InternalJobName,
		JobName:         result.JobName,
		RunTime:         runTime,
		RunLengthMs:     int64(min(result.RunLengthMs, math.MaxInt64)),
		RunStatus:       result.RunStatus,
	})
}

// isInteger reports whether a ClickHouse type is an integer, looking through Nullable and
// LowCardinality.
func isInteger(columnType string) bool {
	for _, wrapper := range []string{"Nullable(", "LowCardinality("} {
		if inner, found := strings.CutPrefix(columnType, wrapper); found {
			return isInteger(strings.TrimSuffix(inner, ")"))
		}
	}
	size, found := strings.CutPrefix(strings.TrimPrefix(columnType, "U"), "Int")
	_, err := strconv.Atoi(size)
	return found && err == nil
}

// round makes a JSON number with a fraction or an exponent whole. Other values stay as they are.
func round(value json.RawMessage) json.RawMessage {
	if bytes.HasPrefix(value, []byte(`"`)) || !bytes.ContainsAny(value, ".eE") {
		return value
	}
	number, err := strconv.ParseFloat(string(value), 64)
	if err != nil { // true and false have an "e"
		return value
	}
	rounded := math.RoundToEven(number)
	if rounded == 0 {
		rounded = 0 // not "-0", which an unsigned column refuses
	}
	return json.RawMessage(strconv.FormatFloat(rounded, 'f', 0, 64))
}
