package proxy

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"adp-proxy/internal/config"
	"adp-proxy/internal/gql"
	"adp-proxy/internal/obs"
	"adp-proxy/internal/rewrite"
)

func newTestExecutor(t *testing.T, upstream string) *Proxy {
	t.Helper()
	cfg, err := config.Load("../../config.yaml")
	if err != nil {
		t.Fatalf("load config: %v", err)
	}
	cfg.ClickHouse.Upstream = upstream
	p, err := New(cfg, rewrite.New(cfg), obs.Noop())
	if err != nil {
		t.Fatalf("new proxy: %v", err)
	}
	return p
}

func TestExecutorQueryParams(t *testing.T) {
	var gotURL string
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotURL = r.URL.String()
		_, _ = w.Write([]byte(`{"data":[]}`))
	}))
	defer up.Close()

	p := newTestExecutor(t, up.URL)
	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	if _, err := p.Query(ctx, gql.Question{SQL: "SELECT 1", Tier: "30m", MaxRows: 4242, Read: io.ReadAll}); err != nil {
		t.Fatalf("query: %v", err)
	}

	for _, want := range []string{
		"default_format=JSON",
		// Without this, DateTime renders in the server's timezone with no offset
		// and every bucket timestamp we return is silently shifted.
		"session_timezone=UTC",
		"max_result_rows=4242",
		"result_overflow_mode=throw",
		"max_rows_to_group_by=4242",
		"group_by_overflow_mode=throw",
		"max_block_size=2048",
		// The handler's deadline aborts our side; ClickHouse keeps executing
		// unless it is told to stop, so a disconnected client could otherwise
		// leave work running.
		"max_execution_time=",
	} {
		if !strings.Contains(gotURL, want) {
			t.Errorf("upstream URL missing %q: %s", want, gotURL)
		}
	}
}

// A result that overflows mid-stream is reported after the 200 and the first
// flushed bytes. Checking only the status would hand the caller a truncated
// body and a JSON decode error instead of the real reason.
func TestExecutorDetectsMidStreamException(t *testing.T) {
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-ClickHouse-Exception-Code", "396")
		w.Header().Set("X-ClickHouse-Query-Id", "qid-123")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte(`{"data":[{"t":"x"}` + "\nCode: 396. DB::Exception: Limit for result exceeded"))
	}))
	defer up.Close()

	p := newTestExecutor(t, up.URL)
	_, err := p.Query(context.Background(), gql.Question{SQL: "SELECT 1", MaxRows: 10, Read: io.ReadAll})
	if err == nil {
		t.Fatal("expected an error for a mid-stream exception")
	}
	if strings.Contains(err.Error(), "invalid character") || strings.Contains(err.Error(), "decode") {
		t.Errorf("reported as a decode failure rather than an upstream error: %v", err)
	}
	if !strings.Contains(err.Error(), "qid-123") {
		t.Errorf("error should carry the query id for correlation: %v", err)
	}
}

// The endpoint is public and unauthenticated, so upstream detail must reach the
// log rather than the response.
func TestExecutorErrorsDoNotLeakUpstream(t *testing.T) {
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
		_, _ = w.Write([]byte("Code: 60. DB::Exception: Table default.nope doesn't exist. (version 24.8.1.1)"))
	}))
	defer up.Close()

	p := newTestExecutor(t, up.URL)
	_, err := p.Query(context.Background(), gql.Question{SQL: "SELECT 1", MaxRows: 10, Read: io.ReadAll})
	if err == nil {
		t.Fatal("expected an error")
	}
	msg := strings.ToLower(err.Error())
	for _, leak := range []string{"http://", "127.0.0.1", "version", "db::exception", "default_format"} {
		if strings.Contains(msg, leak) {
			t.Errorf("error leaks upstream detail %q: %v", leak, err)
		}
	}

	// Unreachable upstream must be equally quiet.
	up.Close()
	_, err = p.Query(context.Background(), gql.Question{SQL: "SELECT 1", MaxRows: 10, Read: io.ReadAll})
	if err == nil {
		t.Fatal("expected an error for an unreachable upstream")
	}
	if strings.Contains(err.Error(), "http://") {
		t.Errorf("unreachable error leaks the upstream URL: %v", err)
	}
}
