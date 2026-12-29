package ingest

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"

	"github.com/nats-io/nats.go"
	"github.com/nats-io/nats.go/jetstream"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"action-delay-api/internal/clickhouse"
	"action-delay-api/internal/connstr"
)

func TestAllowedTable(t *testing.T) {
	for table, want := range map[string]bool{
		"cron": true, "yabs_results": true, "_x1": true,
		"job_runs": false, "JOB_RUNS_perf": false, "api_errors": false, "Api_Errors_AI": false,
		"": false, "1x": false, "a b": false, "a`b": false, "system.tables": false,
	} {
		assert.Equal(t, want, allowedTable(table), table)
	}
}

func TestRows_Refused(t *testing.T) {
	w := &Writer{}
	assert.ErrorIs(t, w.Rows(t.Context(), []Row{{Table: "job_runs", Data: json.RawMessage(`{}`)}}), ErrTable)
	assert.EqualError(t, w.Rows(t.Context(), []Row{{Table: "cron", Data: json.RawMessage(`{"a b":1}`)}}), "Invalid column name for cron")
	assert.NoError(t, w.Rows(t.Context(), []Row{{Table: "cron", Data: json.RawMessage(`"text"`)}, {Table: "cron", Data: json.RawMessage(`null`)}}), "skipped")
}

func TestRound(t *testing.T) {
	for value, want := range map[string]string{
		"12": "12", "1.5": "2", "2.5": "2", "-0.2": "0", "1e3": "1000", "18446744073709551615": "18446744073709551615",
		`"1.5"`: `"1.5"`, "true": "true", "null": "null",
	} {
		assert.Equal(t, want, string(round(json.RawMessage(value))), value)
	}
	for columnType, want := range map[string]bool{
		"UInt64": true, "Int8": true, "Nullable(UInt32)": true, "LowCardinality(Nullable(Int64))": true,
		"Float64": false, "String": false, "IntervalDay": false, "Array(UInt8)": false, "": false,
	} {
		assert.Equal(t, want, isInteger(columnType), columnType)
	}
}

// fakeStream answers every publish at once.
type fakeStream struct {
	jetstream.JetStream
	sent []*nats.Msg
}

type stored struct{ jetstream.PubAckFuture }

func (stored) Ok() <-chan *jetstream.PubAck {
	answer := make(chan *jetstream.PubAck, 1)
	answer <- &jetstream.PubAck{}
	return answer
}
func (stored) Err() <-chan error { return nil }

func (f *fakeStream) PublishMsgAsync(message *nats.Msg, _ ...jetstream.PublishOpt) (jetstream.PubAckFuture, error) {
	f.sent = append(f.sent, message)
	return stored{}, nil
}

// The id decides what NATS and clickhouse-sync take for a row they have already.
func TestRowID(t *testing.T) {
	post := func(table string, rows ...string) []string {
		sent, ids := map[string]int{}, []string{}
		for _, row := range rows {
			ids = append(ids, rowID(table, []byte(row), sent))
		}
		return ids
	}
	first := post("cron", `{"a":1}`, `{"a":2}`, `{"a":1}`)
	assert.Equal(t, first, post("cron", `{"a":1}`, `{"a":2}`, `{"a":1}`), "the same post again")
	assert.NotEqual(t, first[0], first[1])
	assert.NotEqual(t, first[0], first[2], "equal rows of one post are all kept")
	assert.NotEqual(t, first[0], post("yabs_results", `{"a":1}`)[0])
}

func TestStreamOnly(t *testing.T) {
	database := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		assert.NotContains(t, r.URL.RawQuery, "INSERT", "nothing is written from here")
		_, _ = w.Write([]byte(`{"name":"time","type":"DateTime"}` + "\n"))
	}))
	address, err := url.Parse(database.URL)
	require.NoError(t, err)
	settings, err := connstr.ParseClickHouse("Host=" + address.Hostname() + ";Port=" + address.Port())
	require.NoError(t, err)
	stream := &fakeStream{}
	w := &Writer{clickhouse: clickhouse.New(settings), nats: stream, streamOnly: true}
	row := []Row{{Table: "cron", Data: json.RawMessage(`{"time":"2026-12-29T03:00:00Z"}`)}}

	require.NoError(t, w.Rows(t.Context(), row))
	require.Len(t, stream.sent, 1)
	assert.Equal(t, "clickhouse.cron", stream.sent[0].Subject)
	assert.Equal(t, "1", stream.sent[0].Header.Get("Stream-Only"))

	assert.ErrorContains(t, w.Rows(t.Context(), []Row{{Table: "cron", Data: json.RawMessage(`{"tme":1}`)}}), "no column tme")
	assert.Len(t, stream.sent, 1)

	database.Close()
	require.NoError(t, w.Rows(t.Context(), row), "taken in while ClickHouse is down")
	assert.Len(t, stream.sent, 2)
}
