// Package clickhouse asks ClickHouse for the statistics of past runs, and writes rows to it, over
// its HTTP interface. There is no connection to set up, so the API starts and carries on when
// ClickHouse is down.
package clickhouse

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"

	"action-delay-api/internal/connstr"
)

const (
	timeout       = 60 * time.Second
	maxAnswerSize = 64 << 20

	// nginx waits this many seconds for an answer. Without it ClickHouse would work on for nobody.
	maxQuerySeconds = "20"

	maxQueries = 16 // at once, for all visitors
	queryWait  = 5 * time.Second
)

// ErrBusy is the answer when too many visitors ask at once.
var ErrBusy = errors.New("too many questions to ClickHouse at once")

var tracer = otel.Tracer("action-delay-api/clickhouse")

// Client talks to one ClickHouse database.
type Client struct {
	settings connstr.ClickHouse
	http     *http.Client
	places   chan struct{} // one for each question that is running
}

// New returns a Client. It doesn't connect.
func New(settings connstr.ClickHouse) *Client {
	transport := http.DefaultTransport.(*http.Transport).Clone()
	transport.MaxIdleConnsPerHost = 16
	return &Client{settings: settings, http: &http.Client{Transport: transport, Timeout: timeout}, places: make(chan struct{}, maxQueries)}
}

// params are the values of a query's {name:Type} placeholders.
type params map[string]any

// query is read for what visitors ask: only maxQueries of those run at once.
func query[T any](ctx context.Context, c *Client, name, sql string, values params) ([]T, error) {
	select {
	case c.places <- struct{}{}:
		defer func() { <-c.places }()
	case <-ctx.Done():
		return nil, ctx.Err()
	case <-time.After(queryWait):
		return nil, fmt.Errorf("%s: %w", name, ErrBusy)
	}
	return read[T](ctx, c, name, sql, values)
}

// read runs a SELECT and decodes each row into a T by its json tags. The result is never nil, so
// that no rows become "[]" in an answer.
func read[T any](ctx context.Context, c *Client, name, sql string, values params) ([]T, error) {
	arguments := url.Values{
		"default_format":          {"JSONEachRow"},
		"date_time_output_format": {"iso"}, // 2026-12-26T22:15:00Z, which time.Time reads
		"max_execution_time":      {maxQuerySeconds},
		// Stop when the visitor leaves. ClickHouse only does that for questions that can't write.
		"cancel_http_readonly_queries_on_client_close": {"1"},
		"readonly": {"2"},
	}
	for key, value := range values {
		arguments.Set("param_"+key, literal(value))
	}
	raw, err := c.post(ctx, "clickhouse "+name, sql, arguments, strings.NewReader(sql))
	if err != nil {
		return nil, fmt.Errorf("%s: %w", name, err)
	}
	rows := []T{}
	for decoder := json.NewDecoder(bytes.NewReader(raw)); decoder.More(); {
		var row T
		if err := decoder.Decode(&row); err != nil {
			return nil, fmt.Errorf("%s: %w", name, err)
		}
		rows = append(rows, row)
	}
	return rows, nil
}

// Insert writes rows, each one JSON object, into a table. ClickHouse converts every value to its
// column's type: dates may be ISO 8601, a column that is missing gets its default, and a key that
// is not a column is an error. The caller has checked the table's name.
func (c *Client) Insert(ctx context.Context, table string, rows [][]byte) error {
	sql := "INSERT INTO `" + table + "` FORMAT JSONEachRow"
	_, err := c.post(ctx, "clickhouse insert", sql, url.Values{
		"query":                            {sql},
		"date_time_input_format":           {"best_effort"},
		"input_format_skip_unknown_fields": {"0"},
	}, bytes.NewReader(bytes.Join(rows, []byte("\n"))))
	if err != nil {
		return fmt.Errorf("insert into %s: %w", table, err)
	}
	return nil
}

// ColumnTypes returns the types of a table's columns. It is empty for a table that doesn't exist.
func (c *Client) ColumnTypes(ctx context.Context, table string) (map[string]string, error) {
	rows, err := read[struct{ Name, Type string }](ctx, c, "columns",
		"SELECT name, type FROM system.columns WHERE database = currentDatabase() AND table = {table:String}", params{"table": table})
	if err != nil {
		return nil, err
	}
	types := make(map[string]string, len(rows))
	for _, row := range rows {
		types[row.Name] = row.Type
	}
	return types, nil
}

func (c *Client) post(ctx context.Context, span, sql string, arguments url.Values, body io.Reader) (_ []byte, err error) {
	ctx, current := tracer.Start(ctx, span, trace.WithSpanKind(trace.SpanKindClient), trace.WithAttributes(
		attribute.String("db.system.name", "clickhouse"), attribute.String("db.query.text", sql)))
	defer func() {
		if err != nil {
			current.SetStatus(codes.Error, err.Error())
		}
		current.End()
	}()

	arguments.Set("database", c.settings.Database)
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, c.settings.URL()+"?"+arguments.Encode(), body)
	if err != nil {
		return nil, err
	}
	request.Header.Set("X-ClickHouse-User", c.settings.User)
	request.Header.Set("X-ClickHouse-Key", c.settings.Password)
	response, err := c.http.Do(request)
	if err != nil {
		if failure := new(url.Error); errors.As(err, &failure) {
			err = failure.Err // without the address, which holds the whole query
		}
		return nil, err
	}
	defer response.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(response.Body, maxAnswerSize+1))
	if err != nil {
		return nil, err
	}
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("HTTP %d: %.400s", response.StatusCode, bytes.TrimSpace(raw))
	}
	if len(raw) > maxAnswerSize {
		return nil, errors.New("the answer is too large")
	}
	return raw, nil
}

var quoter = strings.NewReplacer(`\`, `\\`, `'`, `\'`, "\n", `\n`, "\t", `\t`)

// literal writes a value as ClickHouse reads it in a parameter.
func literal(value any) string {
	switch value := value.(type) {
	case time.Time:
		return value.UTC().Format(time.DateTime)
	case []string:
		quoted := make([]string, len(value))
		for i, s := range value {
			quoted[i] = "'" + quoter.Replace(s) + "'"
		}
		return "[" + strings.Join(quoted, ",") + "]"
	default:
		return quoter.Replace(fmt.Sprint(value))
	}
}
