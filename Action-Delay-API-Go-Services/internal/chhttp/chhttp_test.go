package chhttp

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"action-delay-services/internal/connstr"
)

func client(t *testing.T, status int, body string, seen *string) *Client {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		query, _ := io.ReadAll(r.Body)
		if seen != nil {
			*seen = r.URL.RawQuery + " " + r.Header.Get("X-ClickHouse-User") + ":" + r.Header.Get("X-ClickHouse-Key") + " " + string(query)
		}
		w.WriteHeader(status)
		_, _ = io.WriteString(w, body)
	}))
	t.Cleanup(server.Close)
	host, port, _ := strings.Cut(strings.TrimPrefix(server.URL, "http://"), ":")
	settings, err := connstr.ParseClickHouse("Host=" + host + ";Port=" + port + ";Username=reader;password=pw;Database=default")
	require.NoError(t, err)
	return New(settings)
}

func TestQuery(t *testing.T) {
	var seen string
	rows, err := client(t, 200, "workerlogs\t816216.7179627923\t25086\nidle\tnan\tnan\n", &seen).Query(context.Background(), "SELECT 1")
	require.NoError(t, err)
	assert.Equal(t, [][]string{{"workerlogs", "816216.7179627923", "25086"}, {"idle", "nan", "nan"}}, rows)
	assert.Equal(t, "database=default reader:pw SELECT 1 FORMAT TabSeparated", seen)

	rows, err = client(t, 200, "", nil).Query(context.Background(), "SELECT 1")
	require.NoError(t, err)
	assert.Empty(t, rows)

	_, err = client(t, 404, "Code: 47. DB::Exception: Unknown expression identifier `nope`.\n", nil).Query(context.Background(), "SELECT nope")
	assert.EqualError(t, err, "clickhouse answered HTTP 404: Code: 47. DB::Exception: Unknown expression identifier `nope`.")
}

func TestQueryErrorHidesNothingSecretButTheURL(t *testing.T) {
	settings, err := connstr.ParseClickHouse("Host=127.0.0.1;Port=1;Username=reader;password=secret-pw")
	require.NoError(t, err)
	_, err = New(settings).Query(context.Background(), "SELECT 1")
	require.Error(t, err)
	assert.Contains(t, err.Error(), "connection refused")
	assert.NotContains(t, err.Error(), "secret-pw")
}

func TestInsert(t *testing.T) {
	var seen, token string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		token = r.URL.Query().Get("insert_deduplication_token")
		seen = r.URL.Query().Get("query") + "|" + r.URL.Query().Get("database") + "|" + r.URL.Query().Get("date_time_input_format") +
			"|" + r.URL.Query().Get("input_format_skip_unknown_fields") + "|" + r.Header.Get("X-ClickHouse-User") + "|" + string(body)
		if strings.Contains(string(body), "bad") {
			w.WriteHeader(http.StatusBadRequest)
			_, _ = io.WriteString(w, "Code: 27. DB::Exception: Cannot parse input: expected ',' before: '.998'")
		}
	}))
	defer server.Close()
	host, port, _ := strings.Cut(strings.TrimPrefix(server.URL, "http://"), ":")
	settings, err := connstr.ParseClickHouse("Host=" + host + ";Port=" + port + ";Username=writer;password=pw;Database=default")
	require.NoError(t, err)
	c := New(settings)

	require.NoError(t, c.Insert(context.Background(), "job_runs", []byte("{\"job_name\":\"dns\"}\n"), "token-1"))
	assert.Equal(t, "INSERT INTO `job_runs` FORMAT JSONEachRow|default|best_effort|0|writer|{\"job_name\":\"dns\"}\n", seen)
	assert.Equal(t, "token-1", token)

	err = c.Insert(context.Background(), "yabs_results", []byte("bad"), "")
	var refused *StatusError
	require.ErrorAs(t, err, &refused)
	assert.Equal(t, 400, refused.Code)
	assert.Contains(t, err.Error(), "Cannot parse input")
}
