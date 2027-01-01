package proxy

import (
	"context"
	"errors"
	"log/slog"
	"net/url"
	"strconv"
	"time"

	"adp-proxy/internal/gql"

	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"
)

// line is where GraphQL questions wait for ClickHouse, so that many large ones at once can't use up
// the server's memory: the website's largest charts take about 500 MB each.
//
// What a question needs can't be told from its text. So each one first runs as a small one, with
// little memory and time. ClickHouse ends a large one within 0.1 s, and then it runs again in a
// line of its own. This way small ones never wait for large ones.
type line struct {
	places        chan struct{}
	seconds       int   // how long a question may take, 0 for as long as the visitor waits
	memory        int64 // how much memory it may take, 0 for what ClickHouse allows the user
	hasLargerLine bool
}

// errLarge says that a question needs more than a small one may have.
var errLarge = errors.New("not a small question")

// Query runs a statement the GraphQL layer generated and returns ClickHouse's JSON body.
func (p *Proxy) Query(ctx context.Context, asked gql.Question) ([]byte, error) {
	body, err := p.inTurn(ctx, p.small, asked)
	if errors.Is(err, errLarge) {
		return p.inTurn(ctx, p.large, asked)
	}
	return body, err
}

// inTurn waits for a place in the line and asks.
func (p *Proxy) inTurn(ctx context.Context, l line, asked gql.Question) ([]byte, error) {
	start := time.Now()
	select {
	case l.places <- struct{}{}:
		defer func() { <-l.places }()
		return p.ask(ctx, asked, l, time.Since(start))
	case <-ctx.Done():
		if !errors.Is(ctx.Err(), context.Canceled) { // the visitor is still there
			trace.SpanFromContext(ctx).SetStatus(codes.Error, gql.ErrBusy.Error())
			p.o.CountQuery(ctx, "graphql_refused")
			p.o.Logger.LogAttrs(ctx, slog.LevelWarn, "graphql question waited too long", slog.String("field", asked.Field),
				slog.String("table", asked.Table), slog.Int("span_min", asked.SpanMin), slog.Float64("wait_ms", msSince(start)))
		}
		return nil, gql.ErrBusy
	}
}

// limits adds what a question in this line may use to ClickHouse's settings.
func (l line) limits(ctx context.Context, q url.Values) {
	seconds := l.seconds
	if deadline, ok := ctx.Deadline(); ok {
		if left := int(time.Until(deadline).Seconds()); seconds == 0 || left < seconds {
			seconds = left
		}
	}
	if seconds > 0 {
		q.Set("max_execution_time", strconv.Itoa(seconds))
	}
	if l.memory > 0 {
		q.Set("max_memory_usage", strconv.FormatInt(l.memory, 10))
		// Otherwise ClickHouse goes on with files on the disk, slowly, instead of saying that it is large.
		q.Set("max_bytes_ratio_before_external_group_by", "0")
		q.Set("max_bytes_ratio_before_external_sort", "0")
	}
}
