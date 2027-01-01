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

// line says what a GraphQL question may use, and how many of its kind run at once.
//
// Small ones only have limits of their own and never wait. Large ones wait for each other, because
// many at once would use up the server's memory: the website's largest charts take about 500 MB each.
//
// What a question needs can't be told from its text. So each one first runs as a small one, with
// little memory and time. ClickHouse ends a large one, usually within 0.1 s, and then it runs again
// in the line of the large ones. Small ones that find ClickHouse without any memory left go there too.
type line struct {
	places        chan struct{} // nil if nobody has to wait
	seconds       int           // how long a question may take, 0 for as long as the visitor waits
	memory        int64         // how much memory it may take, 0 for what ClickHouse allows the user
	hasLargerLine bool
}

var (
	errLarge = errors.New("not a small question") // it needs more than a small one may have
	errFull  = errors.New("no memory left")       // all questions together need more than ClickHouse has
)

const askAgain = 300 * time.Millisecond

// Query runs a statement the GraphQL layer generated and returns ClickHouse's JSON body.
func (p *Proxy) Query(ctx context.Context, asked gql.Question) ([]byte, error) {
	body, err := p.inTurn(ctx, p.small, asked)
	if errors.Is(err, errLarge) || errors.Is(err, errFull) {
		return p.inTurn(ctx, p.large, asked)
	}
	return body, err
}

// inTurn waits for a place in the line, if it has places, and asks.
func (p *Proxy) inTurn(ctx context.Context, l line, asked gql.Question) ([]byte, error) {
	if l.places == nil {
		return p.ask(ctx, asked, l, 0)
	}
	start := time.Now()
	select {
	case l.places <- struct{}{}:
		defer func() { <-l.places }()
	case <-ctx.Done():
		return nil, p.waitedTooLong(ctx, asked, start)
	}
	// While ClickHouse has no memory left, it asks again and keeps its place, so that the others don't
	// all ask at once.
	for {
		body, err := p.ask(ctx, asked, l, time.Since(start))
		if !errors.Is(err, errFull) {
			return body, err
		}
		select {
		case <-time.After(askAgain):
		case <-ctx.Done():
			return nil, p.waitedTooLong(ctx, asked, start)
		}
	}
}

func (p *Proxy) waitedTooLong(ctx context.Context, asked gql.Question, since time.Time) error {
	if !errors.Is(ctx.Err(), context.Canceled) { // the visitor is still there
		trace.SpanFromContext(ctx).SetStatus(codes.Error, gql.ErrBusy.Error())
		p.o.CountQuery(ctx, "graphql_refused")
		p.o.Logger.LogAttrs(ctx, slog.LevelWarn, "graphql question waited too long", slog.String("field", asked.Field),
			slog.String("table", asked.Table), slog.Int("span_min", asked.SpanMin), slog.Float64("wait_ms", msSince(since)))
	}
	return gql.ErrBusy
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
