//go:build e2e

// End-to-end suite: stands the proxy in front of a real ClickHouse (brought up
// via docker-compose.e2e.yml) and proves two things on real data — the proxy
// retargets long-range queries onto the materialized-view tier, and the merged
// MV answer is numerically identical to computing it from the raw table.
// Run it with `make test-e2e`.
package proxy

import (
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strconv"
	"strings"
	"testing"
	"time"

	"adp-proxy/internal/config"
	"adp-proxy/internal/obs"
	"adp-proxy/internal/rewrite"

	"github.com/labstack/echo/v4"
)

const (
	seedFrom = 1751328000 // 2025-07-01T00:00:00Z
	day      = 86400
)

func chBase() string {
	if v := os.Getenv("CH_HTTP"); v != "" {
		return v
	}
	return "http://localhost:8123"
}

func TestE2E(t *testing.T) {
	client := &http.Client{Timeout: 30 * time.Second}
	base := chBase()
	if !chReachable(client, base) {
		t.Skipf("ClickHouse not reachable at %s; run: make test-e2e", base)
	}

	setupSchema(t, client, base)

	// Proxy in-process, pointed at the real ClickHouse.
	cfg, err := config.Load("../../config.yaml")
	if err != nil {
		t.Fatalf("load config: %v", err)
	}
	cfg.ClickHouse.Upstream = base
	p, err := New(cfg, rewrite.New(cfg), obs.Noop())
	if err != nil {
		t.Fatalf("new proxy: %v", err)
	}
	e := echo.New()
	e.HideBanner = true
	p.Register(e)
	srv := httptest.NewServer(e)
	defer srv.Close()

	to90 := seedFrom + 90*day

	t.Run("long_range_retargets_to_mv", func(t *testing.T) {
		q := `SELECT job_name, toStartOfInterval(run_time, INTERVAL 1 MINUTE) AS t, median(run_length) AS median_time ` +
			`FROM job_runs WHERE run_time >= toDateTime(` + itoa(seedFrom) + `) AND run_time <= toDateTime(` + itoa(to90) + `) ` +
			`AND run_status = 'Deployed' GROUP BY job_name, t ORDER BY t, job_name`
		hdr, body := viaProxy(t, client, srv.URL, q)

		if hdr.Get("X-Adp-Rewritten") != "true" {
			t.Fatalf("expected rewrite, got header X-Adp-Rewritten=%q", hdr.Get("X-Adp-Rewritten"))
		}
		if hdr.Get("X-Adp-Tier") != "m30" {
			t.Errorf("X-Adp-Tier: got %q want m30", hdr.Get("X-Adp-Tier"))
		}
		if hdr.Get("X-Adp-Interval-Min") != "360" {
			t.Errorf("X-Adp-Interval-Min: got %q want 360", hdr.Get("X-Adp-Interval-Min"))
		}
		rows := parseTSV(body)
		if len(rows) == 0 {
			t.Fatal("no rows returned")
		}
		for _, r := range rows {
			want := map[string]string{"jobA": "100", "jobB": "200"}[r[0]]
			if r[2] != want {
				t.Fatalf("median for %s: got %s want %s", r[0], r[2], want)
			}
		}
	})

	t.Run("mv_answer_equals_raw_answer", func(t *testing.T) {
		// Same logical query at the same 360-min bucket, once via the proxy
		// (reads the MV through medianMerge) and once computed directly from the
		// raw table. The two must agree row-for-row.
		proxQ := `SELECT job_name, toStartOfInterval(run_time, INTERVAL 1 MINUTE) AS t, median(run_length) AS m ` +
			`FROM job_runs WHERE run_time >= toDateTime(` + itoa(seedFrom) + `) AND run_time <= toDateTime(` + itoa(to90) + `) ` +
			`AND run_status = 'Deployed' GROUP BY job_name, t ORDER BY t, job_name`
		_, proxBody := viaProxy(t, client, srv.URL, proxQ)

		rawQ := `SELECT job_name, toStartOfInterval(run_time, INTERVAL 360 MINUTE) AS t, median(run_length) AS m ` +
			`FROM job_runs WHERE run_time >= toDateTime(` + itoa(seedFrom) + `) AND run_time <= toDateTime(` + itoa(to90) + `) ` +
			`AND run_status = 'Deployed' GROUP BY job_name, t ORDER BY t, job_name`
		rawBody := chQuery(t, client, base, rawQ)

		if strings.TrimSpace(proxBody) != strings.TrimSpace(rawBody) {
			t.Fatalf("MV path differs from raw path:\nproxy:\n%s\nraw:\n%s", proxBody, rawBody)
		}
	})

	t.Run("short_range_passes_through", func(t *testing.T) {
		to3h := seedFrom + 3*3600
		q := `SELECT job_name, toStartOfInterval(run_time, INTERVAL 1 MINUTE) AS t, median(run_length) AS median_time ` +
			`FROM job_runs WHERE run_time >= toDateTime(` + itoa(seedFrom) + `) AND run_time <= toDateTime(` + itoa(to3h) + `) ` +
			`AND run_status = 'Deployed' GROUP BY job_name, t ORDER BY t, job_name`
		hdr, body := viaProxy(t, client, srv.URL, q)

		if hdr.Get("X-Adp-Rewritten") != "false" {
			t.Errorf("short range should pass through, got X-Adp-Rewritten=%q", hdr.Get("X-Adp-Rewritten"))
		}
		for _, r := range parseTSV(body) {
			want := map[string]string{"jobA": "100", "jobB": "200"}[r[0]]
			if r[2] != want {
				t.Fatalf("median for %s: got %s want %s", r[0], r[2], want)
			}
		}
	})

	t.Run("api_errors_count_merge", func(t *testing.T) {
		q := `SELECT job_name, toStartOfInterval(run_time, INTERVAL 1 MINUTE) AS t, count() AS c ` +
			`FROM api_errors WHERE run_time >= toDateTime(` + itoa(seedFrom) + `) AND run_time <= toDateTime(` + itoa(to90) + `) ` +
			`GROUP BY job_name, t ORDER BY t, job_name`
		hdr, body := viaProxy(t, client, srv.URL, q)

		if hdr.Get("X-Adp-Tier") != "m30" {
			t.Errorf("X-Adp-Tier: got %q want m30", hdr.Get("X-Adp-Tier"))
		}
		// One seeded row per hour => 6 rows per 360-minute bucket.
		for _, r := range parseTSV(body) {
			if r[2] != "6" {
				t.Fatalf("count for %s bucket %s: got %s want 6", r[0], r[1], r[2])
			}
		}
	})

	t.Run("query_log_shows_mv_table", func(t *testing.T) {
		marker := "e2e_marker_" + itoa(int(time.Now().UnixNano()))
		q := `SELECT job_name, toStartOfInterval(run_time, INTERVAL 1 MINUTE) AS t, avg(run_length) AS ` + marker + ` ` +
			`FROM job_runs WHERE run_time >= toDateTime(` + itoa(seedFrom) + `) AND run_time <= toDateTime(` + itoa(to90) + `) ` +
			`AND run_status = 'Deployed' GROUP BY job_name, t`
		viaProxy(t, client, srv.URL, q)

		chQuery(t, client, base, "SYSTEM FLUSH LOGS")
		tables := chQuery(t, client, base,
			`SELECT arrayStringConcat(tables, ',') FROM system.query_log `+
				`WHERE query LIKE '%`+marker+`%' AND type = 'QueryFinish' AND is_initial_query `+
				`ORDER BY event_time DESC LIMIT 1`)
		tables = strings.TrimSpace(tables)
		if tables == "" {
			t.Log("query_log empty (logs may be disabled/delayed); skipping table-read assertion")
			return
		}
		if !strings.Contains(tables, "job_runs_mv_30_mins") {
			t.Errorf("expected MV table read, query_log tables = %q", tables)
		}
	})
}

func setupSchema(t *testing.T, client *http.Client, base string) {
	t.Helper()
	drops := []string{
		"DROP TABLE IF EXISTS job_runs_mv_30_mins",
		"DROP TABLE IF EXISTS job_runs_mv_12_hours",
		"DROP TABLE IF EXISTS api_errors_mv_30_mins",
		"DROP TABLE IF EXISTS api_errors_mv_12_hours",
		"DROP TABLE IF EXISTS job_runs",
		"DROP TABLE IF EXISTS api_errors",
		"DROP TABLE IF EXISTS cron",
	}
	for _, d := range drops {
		chExec(t, client, base, d)
	}
	for _, f := range []string{"ddl.sql", "seed.sql", "mv.sql"} {
		for _, stmt := range sqlStatements(t, "testdata/"+f) {
			chExec(t, client, base, stmt)
		}
	}
}

func chReachable(client *http.Client, base string) bool {
	resp, err := client.Get(base + "/ping")
	if err != nil {
		return false
	}
	defer resp.Body.Close()
	io.Copy(io.Discard, resp.Body)
	return resp.StatusCode == http.StatusOK
}

func chExec(t *testing.T, client *http.Client, base, stmt string) {
	t.Helper()
	resp, err := client.Post(base+"/", "text/plain", strings.NewReader(stmt))
	if err != nil {
		t.Fatalf("ch exec: %v", err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("ch exec failed (%d): %s\nstmt: %s", resp.StatusCode, body, stmt)
	}
}

func chQuery(t *testing.T, client *http.Client, base, sql string) string {
	t.Helper()
	resp, err := client.Post(base+"/?default_format=TabSeparated", "text/plain", strings.NewReader(sql))
	if err != nil {
		t.Fatalf("ch query: %v", err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("ch query failed (%d): %s\nsql: %s", resp.StatusCode, body, sql)
	}
	return string(body)
}

func viaProxy(t *testing.T, client *http.Client, proxyURL, sql string) (http.Header, string) {
	t.Helper()
	resp, err := client.Post(proxyURL+"/?default_format=TabSeparated", "text/plain", strings.NewReader(sql))
	if err != nil {
		t.Fatalf("proxy query: %v", err)
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("proxy query failed (%d): %s\nsql: %s", resp.StatusCode, body, sql)
	}
	return resp.Header, string(body)
}

// sqlStatements reads a .sql file, strips full-line `--` comments, and splits it
// into individual statements (the ClickHouse HTTP interface runs one per call).
func sqlStatements(t *testing.T, path string) []string {
	t.Helper()
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read %s: %v", path, err)
	}
	var b strings.Builder
	for _, line := range strings.Split(string(raw), "\n") {
		if strings.HasPrefix(strings.TrimSpace(line), "--") {
			continue
		}
		b.WriteString(line)
		b.WriteByte('\n')
	}
	var out []string
	for _, s := range strings.Split(b.String(), ";") {
		if strings.TrimSpace(s) != "" {
			out = append(out, s)
		}
	}
	return out
}

func parseTSV(body string) [][]string {
	body = strings.TrimRight(body, "\n")
	if body == "" {
		return nil
	}
	var rows [][]string
	for _, line := range strings.Split(body, "\n") {
		rows = append(rows, strings.Split(line, "\t"))
	}
	return rows
}

func itoa(n int) string {
	return strconv.Itoa(n)
}
