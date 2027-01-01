package proxy

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"adp-proxy/internal/gql"
	"adp-proxy/internal/obs"

	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"
)

// gqlOutcome labels GraphQL traffic in the shared query metrics, so it stays
// separable from the rewriter's own outcomes.
const gqlOutcome = "graphql"

// errUpstream is what a caller sees when ClickHouse fails. The detail goes to
// the log, not the response: this endpoint is public and unauthenticated, and
// the underlying errors carry the upstream host, the generated SQL, and the
// ClickHouse version.
var errUpstream = errors.New("the analytics backend could not serve this query")

// What ClickHouse's exception codes say about a question itself, rather than about the server.
const (
	codeTooManyGroups = "158" // max_rows_to_group_by
	codeTooManyRows   = "396" // max_result_rows
	codeTimeout       = "159" // max_execution_time
	codeMemory        = "241" // max_memory_usage, or all of ClickHouse's
)

// ask sends one question to ClickHouse. GraphQL callers are anonymous, so it
// signs in with the proxy's own (read-only) ClickHouse user.
//
// MaxRows is applied through the same result-row cap the passthrough guard uses
// — ClickHouse errors rather than truncating, so a generated query that somehow
// escapes its bucket bound fails loudly instead of returning a partial series.
func (p *Proxy) ask(ctx context.Context, asked gql.Question, in line, waited time.Duration) (_ []byte, err error) {
	request := trace.SpanFromContext(ctx)
	ctx, span := p.startStep(ctx, "graphql "+asked.Field, asked.SQL)
	span.SetAttributes(attribute.String("adp.table", asked.Table), attribute.String("adp.tier", asked.Tier),
		attribute.Int("adp.interval_min", asked.IntervalMin), attribute.Int("adp.span_min", asked.SpanMin),
		attribute.Int64("adp.wait_ms", waited.Milliseconds()))
	defer func() {
		// GraphQL answers 200 whatever happens, so the request has to be marked too.
		// A visitor who left is not an error.
		if err != nil && !errors.Is(err, errLarge) && !errors.Is(err, errFull) && !errors.Is(ctx.Err(), context.Canceled) {
			span.SetStatus(codes.Error, err.Error())
			request.SetStatus(codes.Error, err.Error())
		}
		span.End()
	}()
	what := []slog.Attr{slog.String("field", asked.Field), slog.String("table", asked.Table), slog.String("tier", asked.Tier),
		slog.Int("interval_min", asked.IntervalMin), slog.Int("span_min", asked.SpanMin),
		slog.Float64("wait_ms", float64(waited.Microseconds())/1000)}
	start := time.Now()

	target := *p.upstream
	q := url.Values{}
	q.Set("default_format", "JSON")
	// Without this, DateTime renders in the server's timezone with no offset in
	// the JSON, and every bucket timestamp we hand back is silently shifted.
	q.Set("session_timezone", "UTC")
	if asked.MaxRows > 0 {
		q.Set("max_result_rows", strconv.Itoa(asked.MaxRows))
		q.Set("result_overflow_mode", "throw")
		// Every group is a row of the answer. With this ClickHouse gives up as soon as there are too
		// many, and not after it has read everything: 0.2 s instead of up to 30.
		q.Set("max_rows_to_group_by", strconv.Itoa(asked.MaxRows))
		q.Set("group_by_overflow_mode", "throw")
	}
	if asked.Tier != "raw" {
		// A row of a summary table is small on the disk, but takes up to 15 KB in memory. ClickHouse
		// would hold 65,000 at a time. With fewer it needs 80 MB instead of 250 for a week of all
		// tests and 450 instead of 760 for a year, and is as fast.
		q.Set("max_block_size", "2048")
	}
	// The handler's context deadline aborts our side of the request, but
	// ClickHouse keeps executing unless told otherwise. The first setting ends the
	// work of a caller who disconnects; it needs a read-only user, which ours is.
	q.Set("cancel_http_readonly_queries_on_client_close", "1")
	in.limits(ctx, q)
	target.RawQuery = q.Encode()

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, target.String(), strings.NewReader(asked.SQL))
	if err != nil {
		return nil, fmt.Errorf("build clickhouse request: %w", err)
	}
	p.setOwnCreds(req)

	resp, err := p.client.Do(req)
	// Recorded here, not after the body read, so this histogram keeps the single
	// meaning the proxy path gives it: time-to-first-byte. Full request duration
	// rides on RequestDur via RecordUpstream below.
	if err == nil && p.o.UpstreamDur != nil {
		p.o.UpstreamDur.Record(ctx, msSince(start))
	}
	if err != nil {
		p.o.CountQuery(ctx, "graphql_unreachable")
		p.o.RecordUpstream(ctx, "graphql_unreachable", obs.UpstreamStats{TotalMs: msSince(start)})
		p.o.Logger.LogAttrs(ctx, slog.LevelError, "graphql upstream request failed",
			append(what, slog.Any("err", err), slog.Float64("total_ms", msSince(start)))...)
		return nil, errUpstream
	}
	defer func() { _ = resp.Body.Close() }()

	body, err := asked.Read(resp.Body)
	if errors.Is(err, gql.ErrBusy) || errors.Is(err, gql.ErrTooLarge) {
		p.o.CountQuery(ctx, "graphql_refused")
		p.o.Logger.LogAttrs(ctx, slog.LevelWarn, "graphql answer refused",
			append(what, slog.Any("err", err), slog.Float64("total_ms", msSince(start)))...)
		return nil, err
	}
	if err != nil {
		p.o.CountQuery(ctx, "graphql_error")
		p.o.Logger.LogAttrs(ctx, slog.LevelError, "graphql upstream read failed",
			append(what, slog.Any("err", err), slog.Float64("total_ms", msSince(start)))...)
		return nil, errUpstream
	}

	sum := parseCHSummary(headerOrTrailer(resp, "X-ClickHouse-Summary"))
	qid := headerOrTrailer(resp, "X-ClickHouse-Query-Id")
	span.SetAttributes(chSpanAttrs(resp.StatusCode, qid, sum, int64(len(body)))...)

	// A result that overflows mid-stream is reported *after* the 200 and the
	// first flushed bytes, via this header — checking the status alone would
	// hand the caller a truncated body and a JSON decode error instead of the
	// real reason.
	excCode := headerOrTrailer(resp, "X-ClickHouse-Exception-Code")
	if resp.StatusCode != http.StatusOK || excCode != "" {
		if excCode == codeMemory && bytes.Contains(body, []byte("(total) memory limit")) {
			p.o.Logger.LogAttrs(ctx, slog.LevelWarn, "clickhouse has no memory left, asking again",
				append(what, slog.Float64("total_ms", msSince(start)))...)
			return nil, errFull
		}
		if in.hasLargerLine && (excCode == codeMemory || excCode == codeTimeout) {
			p.o.Logger.LogAttrs(ctx, slog.LevelInfo, "graphql question is a large one", append(what,
				slog.String("exception_code", excCode), slog.Float64("total_ms", msSince(start)))...)
			return nil, errLarge
		}
		outcome, level, msg, answer := "graphql_error", slog.LevelError, "graphql query failed", errUpstream
		switch excCode {
		case codeTooManyGroups, codeTooManyRows:
			outcome, level, msg, answer = "graphql_refused", slog.LevelWarn, "graphql answer refused", gql.ErrTooManyRows
		case codeTimeout:
			answer = gql.ErrTooSlow
		}
		p.o.CountQuery(ctx, outcome)
		p.o.RecordUpstream(ctx, outcome, sum.stats(start))
		p.o.Logger.LogAttrs(ctx, level, msg, append(what,
			slog.Int("status", resp.StatusCode),
			slog.String("exception_code", excCode),
			slog.String("ch_query_id", qid),
			slog.String("sql", trim(asked.SQL, 4000)),
			slog.String("ch_error", trim(string(body), 2000)),
			slog.Float64("total_ms", msSince(start)))...)
		// The query id is safe to expose and is what an operator needs to find
		// the matching log line.
		if qid != "" {
			return nil, fmt.Errorf("%w (query id %s)", answer, qid)
		}
		return nil, answer
	}

	p.o.CountQuery(ctx, gqlOutcome)
	p.o.RecordUpstream(ctx, gqlOutcome, sum.stats(start))
	p.o.Logger.LogAttrs(ctx, slog.LevelInfo, "graphql query", append(what,
		slog.String("outcome", gqlOutcome),
		slog.String("ch_query_id", qid),
		slog.Int64("read_rows", sum.ReadRows),
		slog.Int64("read_bytes", sum.ReadBytes),
		slog.Int64("result_rows", sum.ResultRows),
		slog.Int64("memory_bytes", sum.MemoryUsage),
		slog.Float64("server_ms", sum.serverMs()),
		slog.Float64("total_ms", msSince(start)),
		slog.Int("resp_bytes", len(body)))...)
	p.o.Logger.Debug("graphql sql", "sql", asked.SQL)

	return body, nil
}

// startStep starts the part of a trace that is spent in ClickHouse, with the SQL it gets.
func (p *Proxy) startStep(ctx context.Context, name, sql string) (context.Context, trace.Span) {
	return p.tracer().Start(ctx, name, trace.WithSpanKind(trace.SpanKindClient), trace.WithAttributes(
		attribute.String("db.system.name", "clickhouse"), attribute.String("db.query.text", trim(sql, 4000))))
}

func trim(s string, n int) string {
	s = strings.TrimSpace(s)
	if len(s) <= n {
		return s
	}
	return s[:n] + "…"
}
