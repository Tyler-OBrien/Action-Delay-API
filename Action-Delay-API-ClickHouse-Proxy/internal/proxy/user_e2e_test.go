//go:build e2e

package proxy

import (
	"context"
	"io"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"adp-proxy/internal/gql"
)

// createUser makes the logins of scripts/clickhouse/logins.sql, so the tests sign in as the servers do.
func createUser(t *testing.T, client *http.Client, base string) {
	t.Helper()
	b, err := os.ReadFile("../../../scripts/clickhouse/logins.sql")
	if err != nil {
		t.Fatal(err)
	}
	// Docker's port forwarding makes the tests come from another address.
	sql := strings.NewReplacer("<adp_proxy>", "for-the-tests", " HOST LOCAL", "").Replace(string(b))
	for _, stmt := range strings.Split(sql, ";\n") {
		if strings.TrimSpace(stmt) != "" {
			chExec(t, client, base, stmt)
		}
	}
	t.Setenv("CH_PASSWORD", "for-the-tests")
}

func TestE2EUserChangesNothing(t *testing.T) {
	client := &http.Client{Timeout: 30 * time.Second}
	base := chBase()
	if !chReachable(client, base) {
		t.Fatalf("ClickHouse not reachable at %s; run: make test-e2e", base)
	}
	setupSchema(t, client, base)
	createUser(t, client, base)
	p := newTestExecutor(t, base)

	if _, err := p.Query(context.Background(), gql.Question{SQL: "SELECT count() FROM job_runs", MaxRows: 10, Read: io.ReadAll}); err != nil {
		t.Fatalf("can't read: %v", err)
	}
	before := chQuery(t, client, base, "SELECT count() FROM job_runs")
	for _, sql := range []string{
		"INSERT INTO job_runs SELECT * FROM job_runs",
		"ALTER TABLE job_runs DELETE WHERE 1",
		"TRUNCATE TABLE job_runs",
		"DROP TABLE job_runs",
		"CREATE TABLE extra (a UInt8) ENGINE = Memory",
		"CREATE USER other",
		"SET readonly = 0",
		"SELECT * FROM url('http://127.0.0.1:8123/ping', 'LineAsString')",
		"SELECT * FROM file('/etc/passwd', 'LineAsString')",
		"SELECT name FROM system.users",
	} {
		if out, err := p.Query(context.Background(), gql.Question{SQL: sql, MaxRows: 10, Read: io.ReadAll}); err == nil {
			t.Errorf("%s: allowed, answered %.100s", sql, out)
		}
	}
	if after := chQuery(t, client, base, "SELECT count() FROM job_runs"); after != before {
		t.Errorf("rows before %s, after %s", before, after)
	}
}
