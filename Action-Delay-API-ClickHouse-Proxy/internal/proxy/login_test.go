package proxy

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"

	"adp-proxy/internal/gql"
)

// The proxy's own login is for GraphQL. If forwarded SQL got it too, any program
// that reaches the port could use ClickHouse without one.
func TestForwardedSQLNeverGetsTheProxysLogin(t *testing.T) {
	var user, key string
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		user, key = r.Header.Get("X-ClickHouse-User"), r.Header.Get("X-ClickHouse-Key")
		_, _ = io.WriteString(w, `{"data":[]}`)
	}))
	defer up.Close()
	t.Setenv("CH_PASSWORD", "secret")

	e := newTestProxy(t, up.URL)
	e.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodPost, "/", strings.NewReader("SELECT 1")))
	if user != "" || key != "" {
		t.Errorf("SQL without a login was signed in as %q", user)
	}

	req := httptest.NewRequest(http.MethodPost, "/", strings.NewReader("SELECT 1"))
	req.Header.Set("X-ClickHouse-User", "grafana")
	req.Header.Set("X-ClickHouse-Key", "its own")
	e.ServeHTTP(httptest.NewRecorder(), req)
	if user != "grafana" || key != "its own" {
		t.Errorf("the sender's login arrived as %q", user)
	}

	if _, err := newTestExecutor(t, up.URL).Query(context.Background(), gql.Question{SQL: "SELECT 1", MaxRows: 10, Read: io.ReadAll}); err != nil {
		t.Fatal(err)
	}
	if user != "adp_proxy" || key != "secret" {
		t.Errorf("GraphQL was signed in as %q", user)
	}
}

// ClickHouse also takes SQL in the address. The body is its data then.
func TestSQLInTheAddressIsLimitedAndNotRewritten(t *testing.T) {
	var got url.Values
	var body string
	up := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		got, body = r.URL.Query(), string(b)
	}))
	defer up.Close()
	e := newTestProxy(t, up.URL)

	// On its own this would be rewritten.
	b, err := os.ReadFile("../rewrite/testdata/queries/mv_swap_90d.in.sql")
	if err != nil {
		t.Fatal(err)
	}
	data := string(b)
	for sql, limit := range map[string]string{
		"SELECT * FROM job_runs":                  "50000",
		"SELECT * FROM system.tables":             "",
		"INSERT INTO job_runs FORMAT JSONEachRow": "",
	} {
		e.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest(http.MethodPost, "/?query="+url.QueryEscape(sql), strings.NewReader(data)))
		if got.Get("query") != sql || body != data {
			t.Errorf("%s: arrived changed", sql)
		}
		if got.Get("max_result_rows") != limit {
			t.Errorf("%s: row limit %q, want %q", sql, got.Get("max_result_rows"), limit)
		}
	}
}
