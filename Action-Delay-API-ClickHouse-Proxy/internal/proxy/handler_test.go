package proxy

import (
	"bytes"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"adp-proxy/internal/config"
	"adp-proxy/internal/obs"
	"adp-proxy/internal/rewrite"

	"github.com/labstack/echo/v4"
)

// newTestProxy wires a Proxy whose upstream is a stub server that echoes back the
// SQL body it received, so a test can assert exactly what the proxy forwarded.
func newTestProxy(t *testing.T, upstream string) *echo.Echo {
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
	e := echo.New()
	e.HideBanner = true
	p.Register(e)
	return e
}

// newTestProxyWithLog wires a proxy whose Obs has a JSON logger capturing to the
// returned buffer (instruments left nil — the handler nil-checks them). This lets
// a test observe the per-query "query" / error log lines that obs.Noop() discards.
func newTestProxyWithLog(t *testing.T, upstream string) (*echo.Echo, *bytes.Buffer) {
	t.Helper()
	cfg, err := config.Load("../../config.yaml")
	if err != nil {
		t.Fatalf("load config: %v", err)
	}
	cfg.ClickHouse.Upstream = upstream
	buf := &bytes.Buffer{}
	o := &obs.Obs{Logger: slog.New(slog.NewJSONHandler(buf, &slog.HandlerOptions{Level: slog.LevelInfo}))}
	p, err := New(cfg, rewrite.New(cfg), o)
	if err != nil {
		t.Fatalf("new proxy: %v", err)
	}
	e := echo.New()
	e.HideBanner = true
	p.Register(e)
	return e, buf
}

func TestProxyRewritesLongRange(t *testing.T) {
	var gotBody string
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		gotBody = string(b)
		w.Header().Set("X-ClickHouse-Format", "Native")
		w.WriteHeader(http.StatusOK)
		_, _ = io.Copy(w, strings.NewReader("UPSTREAM_OK"))
	}))
	defer up.Close()

	e := newTestProxy(t, up.URL)

	const q = `SELECT job_name, toStartOfInterval(run_time, INTERVAL 1 MINUTE) AS t, median(run_length) AS median_time FROM job_runs WHERE run_time >= toDateTime(1751328000) AND run_time <= toDateTime(1759104000) AND run_status = 'Deployed' GROUP BY job_name, t ORDER BY t`
	req := httptest.NewRequest(http.MethodPost, "/?default_format=Native", strings.NewReader(q))
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status: got %d", rec.Code)
	}
	if rec.Body.String() != "UPSTREAM_OK" {
		t.Fatalf("body not streamed through verbatim: %q", rec.Body.String())
	}
	if rec.Header().Get("X-Adp-Rewritten") != "true" {
		t.Errorf("X-Adp-Rewritten: got %q want true", rec.Header().Get("X-Adp-Rewritten"))
	}
	if rec.Header().Get("X-Adp-Tier") != "m30" {
		t.Errorf("X-Adp-Tier: got %q want m30", rec.Header().Get("X-Adp-Tier"))
	}
	if rec.Header().Get("X-ClickHouse-Format") != "Native" {
		t.Errorf("upstream header not relayed: %q", rec.Header().Get("X-ClickHouse-Format"))
	}
	// The p50 of a quantilesState column reads via quantilesMerge at the state's
	// own levels, indexed to the first — not medianMerge, which expects a
	// different state type. See newQuantileMerge in internal/rewrite/ast.go.
	if !strings.Contains(gotBody, "job_runs_30m") ||
		!strings.Contains(gotBody, "quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_run_length)[1]") {
		t.Errorf("upstream did not receive rewritten SQL, got: %s", gotBody)
	}
	if strings.Contains(gotBody, "run_status") {
		t.Errorf("Deployed filter should have been dropped for the MV, got: %s", gotBody)
	}
}

func TestProxyPassthroughByteIdentical(t *testing.T) {
	var gotBody string
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		gotBody = string(b)
		w.WriteHeader(http.StatusOK)
	}))
	defer up.Close()

	e := newTestProxy(t, up.URL)

	// Non-family table: must be forwarded untouched.
	const q = `SELECT * FROM yabs_results WHERE run_time >= toDateTime(1) AND run_time <= toDateTime(2)`
	req := httptest.NewRequest(http.MethodPost, "/", strings.NewReader(q))
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status: got %d", rec.Code)
	}
	if gotBody != q {
		t.Errorf("passthrough not byte-identical:\n got: %s\nwant: %s", gotBody, q)
	}
	if rec.Header().Get("X-Adp-Rewritten") != "false" {
		t.Errorf("X-Adp-Rewritten: got %q want false", rec.Header().Get("X-Adp-Rewritten"))
	}
}

func TestProxyHealthz(t *testing.T) {
	e := newTestProxy(t, "http://127.0.0.1:0")
	req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK || rec.Body.String() != "ok" {
		t.Fatalf("healthz: got %d %q", rec.Code, rec.Body.String())
	}
}

// TestGuardAppliedToBoundParamQuery proves the passthrough row cap survives the
// whole handler path for an Action-Delay-API-shaped query: bound parameters in
// the SQL, real values in param_* query arguments. These used to be parse errors,
// which skipped the guard entirely.
func TestGuardAppliedToBoundParamQuery(t *testing.T) {
	var gotURL string
	var gotBody string
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotURL = r.URL.String()
		b, _ := io.ReadAll(r.Body)
		gotBody = string(b)
		w.WriteHeader(http.StatusOK)
	}))
	defer up.Close()

	const sql = `SELECT avg(run_length) as avg_run_length, toStartOfInterval(run_time, INTERVAL 5 MINUTES) as time_period ` +
		`FROM "default"."job_runs" WHERE run_time > {startDateTime:DateTime} and run_time < {endDateTime:DateTime} ` +
		`and job_name in {jobs:Array(String)} and run_status = 'Deployed' Group by time_period ORDER BY time_period`

	e := newTestProxy(t, up.URL)
	req := httptest.NewRequest(http.MethodPost,
		"/?database=default&default_format=RowBinaryWithNamesAndTypes&param_startDateTime=2025-07-01+00%3A00%3A00",
		strings.NewReader(sql))
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status: got %d want 200", rec.Code)
	}
	if !strings.Contains(gotURL, "max_result_rows=50000") {
		t.Errorf("upstream URL missing row cap: %s", gotURL)
	}
	if !strings.Contains(gotURL, "result_overflow_mode=throw") {
		t.Errorf("upstream URL missing overflow mode: %s", gotURL)
	}
	// The client's own query arguments must survive alongside the injected ones.
	for _, want := range []string{"database=default", "param_startDateTime", "default_format=RowBinaryWithNamesAndTypes"} {
		if !strings.Contains(gotURL, want) {
			t.Errorf("upstream URL dropped %q: %s", want, gotURL)
		}
	}
	// The body must be the caller's original SQL, placeholders intact.
	if gotBody != sql {
		t.Errorf("body was not forwarded verbatim:\n got: %s\nwant: %s", gotBody, sql)
	}
	if got := rec.Header().Get("X-Adp-Outcome"); got != rewrite.OutcomePassthrough {
		t.Errorf("X-Adp-Outcome: got %q want %q", got, rewrite.OutcomePassthrough)
	}
}
