//go:build e2e

package proxy

import (
	"context"
	"errors"
	"io"
	"net/http"
	"testing"
	"time"

	"adp-proxy/internal/gql"
)

// ClickHouse's own codes and settings, which the other tests only imitate.
func TestE2ELine(t *testing.T) {
	base := chBase()
	client := &http.Client{Timeout: 30 * time.Second}
	if !chReachable(client, base) {
		t.Fatalf("ClickHouse not reachable at %s; run: make test-e2e", base)
	}
	createUser(t, client, base)
	p := newTestExecutor(t, base)
	p.small.seconds = 1
	ctx, cancel := context.WithTimeout(t.Context(), 3500*time.Millisecond)
	defer cancel()

	start := time.Now()
	_, err := p.Query(ctx, gql.Question{SQL: "SELECT number AS t, count() FROM numbers(1000000000000) GROUP BY t ORDER BY t", MaxRows: 50000, Read: io.ReadAll})
	if !errors.Is(err, gql.ErrTooManyRows) || time.Since(start) > time.Second {
		t.Errorf("too many rows: %v after %v", err, time.Since(start))
	}
	start = time.Now()
	_, err = p.Query(ctx, gql.Question{SQL: "SELECT count() FROM numbers(100000000000000) WHERE NOT ignore(sipHash64(number))", MaxRows: 50000, Read: io.ReadAll})
	if !errors.Is(err, gql.ErrTooSlow) || time.Since(start) < 2*time.Second {
		t.Errorf("too slow: %v after %v, want one second as a small one and then two as a large one", err, time.Since(start))
	}
	// Too much memory for a small one, fine for a large one.
	large := gql.Question{SQL: "SELECT length(groupArray(number)) FROM numbers(30000000)", MaxRows: 50000, Read: io.ReadAll}
	if _, err = p.inTurn(t.Context(), p.small, large); !errors.Is(err, errLarge) {
		t.Errorf("a large question as a small one: %v", err)
	}
	if _, err = p.Query(t.Context(), large); err != nil {
		t.Errorf("a large question: %v", err)
	}
}
