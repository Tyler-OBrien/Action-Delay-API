package gql

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/graphql-go/graphql"
	"github.com/graphql-go/graphql/language/ast"
	"github.com/graphql-go/graphql/language/parser"
	"github.com/graphql-go/graphql/language/source"
	"github.com/labstack/echo/v4"
)

const twoFields = `{ a: workersDelay(from:"2025-07-01T00:00:00Z", to:"2025-07-01T01:00:00Z") { points { time avgRunLength } }
	b: workersDelay(from:"2025-07-01T00:00:00Z", to:"2025-07-01T01:00:00Z") { points { time avgRunLength } } }`

const threeRows = `{"data":[{"t":"2025-07-01 00:00:00","avgRunLength":1},{"t":"2025-07-01 00:01:00","avgRunLength":2},{"t":"2025-07-01 00:02:00","avgRunLength":3}]}`

// The second field may only ask for what the first has left, and gets nothing once that's used up.
func TestRowsAreSharedByAllFields(t *testing.T) {
	e, cfg, fe := newTestServer(t)
	fe.body = threeRows

	cfg.GraphQL.MaxRequestRows = 5
	if rec := postQuery(t, e, twoFields); strings.Contains(rec.Body.String(), "errors") {
		t.Fatalf("unexpected error: %s", rec.Body.String())
	}
	if len(fe.sql) != 2 || fe.maxRows != 2 {
		t.Errorf("second question: got %d questions and a limit of %d rows, want 2 and 2", len(fe.sql), fe.maxRows)
	}

	fe.sql, cfg.GraphQL.MaxRequestRows = nil, 3
	rec := postQuery(t, e, twoFields)
	if !strings.Contains(rec.Body.String(), "3 rows in total") || len(fe.sql) != 1 {
		t.Errorf("got %d questions and %s, want one question and an error about the total", len(fe.sql), rec.Body.String())
	}
}

// What a request held is free again afterwards, also after a refusal.
func TestHeldBytes(t *testing.T) {
	e, cfg, fe := newTestServer(t)
	fe.body = threeRows
	one := int64(len(threeRows))

	cfg.GraphQL.LargeAnswerBytes = 2 * one
	cfg.GraphQL.MaxHeldBytes = 1
	if rec := postQuery(t, e, twoFields); strings.Contains(rec.Body.String(), "errors") {
		t.Fatalf("a request without large answers was refused: %s", rec.Body.String())
	}
	cfg.GraphQL.LargeAnswerBytes = 10
	cfg.GraphQL.MaxHeldBytes = 2*one - 11
	for range 3 {
		if rec := postQuery(t, e, twoFields); rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "try again") {
			t.Fatalf("two answers fit although only one should: %s", rec.Body.String())
		}
	}
	cfg.GraphQL.MaxHeldBytes = 2*one - 10
	for range 3 {
		if rec := postQuery(t, e, twoFields); strings.Contains(rec.Body.String(), "errors") {
			t.Fatalf("refused although the earlier requests are over: %s", rec.Body.String())
		}
	}
}

func TestHeldBytesAreShared(t *testing.T) {
	var held atomic.Int64
	a, b := &usage{held: &held, maxHeld: 10}, &usage{held: &held, maxHeld: 10}
	if !a.hold(6) || b.hold(6) {
		t.Error("the second request should not fit next to the first")
	}
	if held.Load() != 6 {
		t.Errorf("%d bytes held after a refusal, want the 6 of the first request", held.Load())
	}
	b.release()
	a.release()
	// What is free for each request counts for nobody else, also when there is no more room.
	a, b, c := &usage{held: &held, maxHeld: 10, free: 5}, &usage{held: &held, maxHeld: 10, free: 5}, &usage{held: &held, maxHeld: 10, free: 5}
	if !a.hold(5) || !a.hold(10) || !b.hold(5) || b.hold(1) || !c.hold(4) {
		t.Error("only what goes beyond the free part should count for all")
	}
	if held.Load() != 10 {
		t.Errorf("%d bytes held, want the 10 that the first request has beyond its free part", held.Load())
	}
	a.release()
	b.release()
	c.release()
	if held.Load() != 0 {
		t.Errorf("%d bytes still held", held.Load())
	}
}

// endless is an answer that never ends, and counts what was read of it.
type endless struct{ read int64 }

func (e *endless) Read(p []byte) (int, error) {
	e.read += int64(len(p))
	return len(p), nil
}

// Reading stops at a limit, it doesn't only complain afterwards.
func TestReadingStops(t *testing.T) {
	var held atomic.Int64
	body := &endless{}
	use := &usage{held: &held, maxHeld: 1 << 30}
	use.hold(5)
	if _, err := use.read(body, 1<<20); !errors.Is(err, ErrTooLarge) || body.read > 2<<20 {
		t.Errorf("got %v after %d bytes, want ErrTooLarge after about 1 MB", err, body.read)
	}
	body, use.maxHeld = &endless{}, 1<<20
	if _, err := use.read(body, 1<<30); !errors.Is(err, ErrBusy) || body.read > 2<<20 {
		t.Errorf("got %v after %d bytes, want ErrBusy after about 1 MB", err, body.read)
	}
	if held.Load() != 5 || use.mine != 5 {
		t.Errorf("%d bytes held after two refused answers, want the 5 from before", held.Load())
	}
}

// leaving is a visitor who goes away while ClickHouse answers.
type leaving struct {
	leave   context.CancelFunc
	working atomic.Bool
}

func (l *leaving) Query(ctx context.Context, q Question) ([]byte, error) {
	l.working.Store(true)
	defer l.working.Store(false)
	l.leave()
	<-ctx.Done() // the question ends with the visitor
	time.Sleep(50 * time.Millisecond)
	return q.Read(strings.NewReader(threeRows))
}

// What a request holds is free again only once its work is over, also when the visitor left.
func TestVisitorLeaves(t *testing.T) {
	cfg := testCfg(t)
	ctx, leave := context.WithCancel(t.Context())
	exec := &leaving{leave: leave}
	schema, err := Build(cfg, NewResolver(cfg, exec))
	if err != nil {
		t.Fatal(err)
	}
	h, e := NewHandler(schema, &cfg.GraphQL), echo.New()
	h.Register(e)
	body, _ := json.Marshal(map[string]string{"query": twoFields})
	e.ServeHTTP(httptest.NewRecorder(), httptest.NewRequestWithContext(ctx, http.MethodPost, cfg.GraphQL.Path, bytes.NewReader(body)))
	if exec.working.Load() {
		t.Error("the request is over, but its work is not")
	}
	if held := h.held.Load(); held != 0 {
		t.Errorf("%d bytes still held", held)
	}
}

// The guard has to be quick and strict for documents that are small but mean a lot of work.
func TestFieldLimits(t *testing.T) {
	const args = `(from:"2025-07-01T00:00:00Z", to:"2025-07-01T01:00:00Z")`
	points := func(fields string) string { return `{ workersDelay` + args + ` { points { ` + fields + ` } } }` }
	doubling := points("...f0")
	for i := range 11 {
		doubling += fmt.Sprintf(" fragment f%d on WorkersDelayPoint { ...f%d ...f%d }", i, i+1, i+1)
	}
	doubling += " fragment f11 on WorkersDelayPoint { time }"
	for name, test := range map[string]struct{ query, want string }{
		"normal":            {points("time avgRunLength"), ""},
		"renamed root":      {`{ a: workersDelay` + args + ` { points { time } } }`, ""},
		"renamed in Query":  {`{ ...r } fragment r on Query { a: workersDelay` + args + ` { points { time } } }`, ""},
		"renamed column":    {points("time a: avgRunLength b: avgRunLength"), "only top-level fields"},
		"renamed points":    {`{ workersDelay` + args + ` { a: points { time } b: points { time } } }`, "only top-level fields"},
		"renamed schema":    {`{ __schema { types { a: name b: name } } }`, "only top-level fields"},
		"renamed in inline": {points("... { a: avgRunLength }"), "only top-level fields"},
		"repeated column":   {points(strings.Repeat("time ", 600)), "the maximum is"},
		"doubling":          {doubling, "the maximum is"},
		"unused fragment":   {points("time") + " fragment u on WorkersDelayPoint { " + strings.Repeat("time ", 600) + "}", "the maximum is"},
	} {
		start := time.Now()
		_, err := checkDocument(test.query, &testCfg(t).GraphQL)
		if (test.want == "") != (err == nil) || (err != nil && !strings.Contains(err.Error(), test.want)) {
			t.Errorf("%s: got %v, want %q", name, err, test.want)
		}
		if took := time.Since(start); took > time.Second {
			t.Errorf("%s: took %v", name, took)
		}
	}
}

// Fragments that use each other many times are visited once, whatever the limits let through.
func TestFragmentsAreVisitedOnce(t *testing.T) {
	const wide = 10
	query := `{ workersDelay { points { ...f0 } } }`
	for i := range wide {
		query += fmt.Sprintf(" fragment f%d on P { %s }", i, strings.Repeat(fmt.Sprintf("...f%d ", i+1), wide))
	}
	query += fmt.Sprintf(" fragment f%d on P { time }", wide)
	doc, err := parser.Parse(parser.ParseParams{Source: source.NewSource(&source.Source{Body: []byte(query)})})
	if err != nil {
		t.Fatal(err)
	}
	fragments := map[string]ast.Definition{}
	for _, def := range doc.Definitions {
		if f, ok := def.(*ast.FragmentDefinition); ok {
			fragments[f.Name.Value] = f
		}
	}
	root := doc.Definitions[0].(*ast.OperationDefinition).SelectionSet.Selections[0].(*ast.Field)
	done := make(chan []string, 1)
	go func() {
		done <- requestedFields(graphql.ResolveParams{Info: graphql.ResolveInfo{FieldASTs: []*ast.Field{root}, Fragments: fragments}}, "points")
	}()
	select {
	case got := <-done:
		if len(got) != 1 || got[0] != "time" {
			t.Errorf("got %v, want time", got)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("still visiting fragments after 5 seconds")
	}
}
