package proxy

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestParseCHSummary(t *testing.T) {
	const full = `{"read_rows":"12345","read_bytes":"67890","written_rows":"1","written_bytes":"2","total_rows_to_read":"100000","result_rows":"50","result_bytes":"2000","elapsed_ns":"1500000"}`
	cases := []struct {
		name    string
		in      string
		present bool
		want    chSummary
	}{
		{
			name:    "full",
			in:      full,
			present: true,
			want: chSummary{
				ReadRows: 12345, ReadBytes: 67890,
				WrittenRows: 1, WrittenBytes: 2,
				TotalRowsToRead: 100000, ResultRows: 50, ResultBytes: 2000,
				ElapsedNs: 1500000, present: true,
			},
		},
		{
			name:    "absent elapsed_ns",
			in:      `{"read_rows":"10","read_bytes":"20","result_rows":"5"}`,
			present: true,
			want: chSummary{
				ReadRows: 10, ReadBytes: 20, ResultRows: 5, present: true,
			},
		},
		{name: "empty", in: "", present: false, want: chSummary{}},
		{name: "malformed", in: "{not json", present: false, want: chSummary{}},
		{
			name:    "partial",
			in:      `{"read_rows":"7"}`,
			present: true,
			want:    chSummary{ReadRows: 7, present: true},
		},
		{
			name:    "bare numbers tolerated",
			in:      `{"read_rows":123,"read_bytes":"456"}`,
			present: true,
			want:    chSummary{ReadRows: 123, ReadBytes: 456, present: true},
		},
		{
			name:    "per-field junk does not drop the rest",
			in:      `{"read_rows":"abc","read_bytes":"456"}`,
			present: true,
			want:    chSummary{ReadRows: 0, ReadBytes: 456, present: true},
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			got := parseCHSummary(c.in)
			if got != c.want {
				t.Fatalf("parseCHSummary(%q) = %+v, want %+v", c.in, got, c.want)
			}
			if got.present != c.present {
				t.Fatalf("present: got %v want %v", got.present, c.present)
			}
		})
	}
}

func TestHeaderOrTrailer(t *testing.T) {
	resp := &http.Response{
		Header:  http.Header{"X-A": {"from-header"}},
		Trailer: http.Header{"X-B": {"from-trailer"}},
	}
	if got := headerOrTrailer(resp, "X-A"); got != "from-header" {
		t.Errorf("header: got %q want from-header", got)
	}
	if got := headerOrTrailer(resp, "X-B"); got != "from-trailer" {
		t.Errorf("trailer fallback: got %q want from-trailer", got)
	}
	if got := headerOrTrailer(resp, "X-Missing"); got != "" {
		t.Errorf("missing: got %q want empty", got)
	}
}

const chSummaryBlob = `{"read_rows":"4096","read_bytes":"131072","written_rows":"0","written_bytes":"0","total_rows_to_read":"4096","result_rows":"12","result_bytes":"480","elapsed_ns":"2500000"}`

// Summary returned as a normal response header (buffered CH response): the proxy
// must read it for its own logging/metrics and still relay it verbatim to the client.
func TestProxyRelaysSummaryHeader(t *testing.T) {
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-ClickHouse-Summary", chSummaryBlob)
		w.Header().Set("X-ClickHouse-Query-Id", "abc-123")
		w.WriteHeader(http.StatusOK)
		_, _ = io.Copy(w, strings.NewReader("ROWS"))
	}))
	defer up.Close()

	e, logs := newTestProxyWithLog(t, up.URL)
	const q = `SELECT job_name, toStartOfInterval(run_time, INTERVAL 1 MINUTE) AS t, median(run_length) AS median_time FROM job_runs WHERE run_time >= toDateTime(1751328000) AND run_time <= toDateTime(1759104000) AND run_status = 'Deployed' GROUP BY job_name, t ORDER BY t`
	req := httptest.NewRequest(http.MethodPost, "/?default_format=Native", strings.NewReader(q))
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status: got %d", rec.Code)
	}
	if rec.Body.String() != "ROWS" {
		t.Fatalf("body not streamed verbatim: %q", rec.Body.String())
	}
	if got := rec.Header().Get("X-ClickHouse-Summary"); got != chSummaryBlob {
		t.Errorf("summary header not relayed: got %q", got)
	}
	if got := rec.Header().Get("X-ClickHouse-Query-Id"); got != "abc-123" {
		t.Errorf("query-id header not relayed: got %q", got)
	}
	// The proxy must have parsed the summary header into its query log.
	if s := logs.String(); !strings.Contains(s, `"read_rows":4096`) || !strings.Contains(s, `"ch_query_id":"abc-123"`) {
		t.Errorf("summary not parsed into query log: %s", s)
	}
}

// Summary returned only as an HTTP trailer (streamed/chunked CH response): the
// proxy reads the body to EOF, which populates resp.Trailer, then reads the
// summary from there. The body must still stream through verbatim.
func TestProxyHandlesSummaryTrailer(t *testing.T) {
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Trailer", "X-ClickHouse-Summary")
		w.WriteHeader(http.StatusOK)
		_, _ = io.Copy(w, strings.NewReader("STREAMED"))
		w.Header().Set("X-ClickHouse-Summary", chSummaryBlob)
	}))
	defer up.Close()

	e, logs := newTestProxyWithLog(t, up.URL)
	const q = `SELECT job_name, toStartOfInterval(run_time, INTERVAL 1 MINUTE) AS t, median(run_length) AS median_time FROM job_runs WHERE run_time >= toDateTime(1751328000) AND run_time <= toDateTime(1759104000) AND run_status = 'Deployed' GROUP BY job_name, t ORDER BY t`
	req := httptest.NewRequest(http.MethodPost, "/?default_format=Native", strings.NewReader(q))
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("status: got %d", rec.Code)
	}
	if rec.Body.String() != "STREAMED" {
		t.Fatalf("body not streamed verbatim: %q", rec.Body.String())
	}
	// The summary arrived only as a trailer; the proxy must have read it via the
	// headerOrTrailer fallback and logged it. This fails if the fallback regresses.
	if s := logs.String(); !strings.Contains(s, `"read_rows":4096`) {
		t.Errorf("trailer summary not parsed into query log: %s", s)
	}
}

// When the upstream is unreachable, a candidate query must still be observable:
// its full rewrite decision is carried on the error log (so it isn't lost just
// because the upstream call failed before the per-query log would run).
func TestProxyLogsDecisionOnUpstreamFailure(t *testing.T) {
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	url := up.URL
	up.Close() // connections are now refused, so client.Do fails fast

	e, logs := newTestProxyWithLog(t, url)
	const q = `SELECT job_name, toStartOfInterval(run_time, INTERVAL 1 MINUTE) AS t, median(run_length) AS median_time FROM job_runs WHERE run_time >= toDateTime(1751328000) AND run_time <= toDateTime(1759104000) AND run_status = 'Deployed' GROUP BY job_name, t ORDER BY t`
	req := httptest.NewRequest(http.MethodPost, "/?default_format=Native", strings.NewReader(q))
	rec := httptest.NewRecorder()
	e.ServeHTTP(rec, req)

	if rec.Code != http.StatusBadGateway {
		t.Fatalf("status: got %d want 502", rec.Code)
	}
	s := logs.String()
	if !strings.Contains(s, "upstream request failed") {
		t.Fatalf("missing upstream-failure log: %s", s)
	}
	if !strings.Contains(s, `"table":"job_runs"`) || !strings.Contains(s, `"tier":"m30"`) {
		t.Errorf("rewrite decision fields not carried on failure log: %s", s)
	}
}
