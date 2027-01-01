// Package proxy is the HTTP front door: it reads each inbound ClickHouse query,
// hands the SQL to the rewriter, forwards the (possibly retargeted) request to
// the upstream ClickHouse HTTP interface, and streams the response straight
// back. A query it cannot accelerate is forwarded byte-for-byte unchanged.
package proxy

import (
	"bytes"
	"cmp"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"adp-proxy/internal/config"
	"adp-proxy/internal/obs"
	"adp-proxy/internal/rewrite"

	"github.com/labstack/echo/v4"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"
)

// hop-by-hop headers must not be forwarded across a proxy (RFC 7230 §6.1).
var hopHeaders = map[string]bool{
	"Connection":          true,
	"Proxy-Connection":    true,
	"Keep-Alive":          true,
	"Te":                  true,
	"Trailer":             true,
	"Transfer-Encoding":   true,
	"Upgrade":             true,
	"Proxy-Authenticate":  true,
	"Proxy-Authorization": true,
}

// Proxy forwards inbound ClickHouse HTTP requests, rewriting recognized queries.
type Proxy struct {
	cfg      *config.Config
	rw       *rewrite.Rewriter
	o        *obs.Obs
	client   *http.Client
	upstream *url.URL
	small    line
	large    line
}

// New builds a Proxy targeting cfg.ClickHouse.Upstream.
func New(cfg *config.Config, rw *rewrite.Rewriter, o *obs.Obs) (*Proxy, error) {
	u, err := url.Parse(cfg.ClickHouse.Upstream)
	if err != nil {
		return nil, err
	}
	return &Proxy{
		cfg:      cfg,
		rw:       rw,
		o:        o,
		upstream: u,
		small: line{places: make(chan struct{}, cfg.GraphQL.SmallAtOnce), seconds: cfg.GraphQL.SmallSeconds,
			memory: cfg.GraphQL.SmallMemory, hasLargerLine: true},
		large: line{places: make(chan struct{}, cfg.GraphQL.LargeAtOnce)},
		client: &http.Client{
			Timeout: 5 * time.Minute,
			Transport: &http.Transport{
				MaxIdleConns:        100,
				MaxIdleConnsPerHost: 100,
				IdleConnTimeout:     90 * time.Second,
			},
		},
	}, nil
}

// Register wires the proxy routes onto an Echo instance.
func (p *Proxy) Register(e *echo.Echo) {
	e.GET("/healthz", p.healthz)
	e.GET("/readyz", p.readyz)
	e.Any("/*", p.handle)
	e.Any("/", p.handle)
}

func (p *Proxy) handle(c echo.Context) error {
	reqStart := time.Now()
	req := c.Request()
	ctx := req.Context()

	raw, err := io.ReadAll(req.Body)
	if err != nil {
		p.o.RecordUpstream(ctx, "bad_request", obs.UpstreamStats{TotalMs: msSince(reqStart)})
		return echo.NewHTTPError(http.StatusBadRequest, "read body")
	}

	body := raw        // bytes forwarded upstream
	rewritten := false // did we replace the body?
	candidate := false // was this a decodable SQL POST?
	var sql string     // decoded inbound SQL (candidates only)
	var res rewrite.Result

	// Only POSTs with a decodable SQL body are rewrite candidates. Everything
	// else (pings, handshakes, schema queries) flows through untouched. With SQL
	// in the address the body is its data, so neither is rewritten, but the row
	// limit still applies.
	if q := req.URL.Query().Get("query"); q != "" {
		res.Guard = p.rw.Rewrite(q).Guard
	} else if req.Method == http.MethodPost && len(raw) > 0 {
		if decoded, ok := decodeBody(raw, req.Header.Get("Content-Encoding")); ok {
			candidate = true
			sql = decoded
			start := time.Now()
			res = p.rw.Rewrite(sql)
			if p.o.RewriteDur != nil {
				p.o.RewriteDur.Record(ctx, msSince(start))
			}
			p.o.CountQuery(ctx, res.Outcome)

			if res.Changed {
				body = []byte(res.SQL)
				rewritten = true
			}
		}
	}

	guard := res.Guard && p.cfg.PassthroughRowLimit > 0
	upReq, err := p.buildUpstream(ctx, req, body, rewritten, guard)
	if err != nil {
		p.o.RecordUpstream(ctx, "build_error", obs.UpstreamStats{TotalMs: msSince(reqStart)})
		p.o.Logger.LogAttrs(ctx, slog.LevelError, "build upstream request",
			append(decisionAttrs(res), slog.Any("err", err), slog.Float64("total_ms", msSince(reqStart)))...)
		return echo.NewHTTPError(http.StatusBadGateway, "upstream")
	}

	// The SQL is only kept for a table of ours: anything else could be a statement
	// with a password in it.
	table, kept := cmp.Or(res.Table, res.Family, "other"), ""
	if res.Table != "" || res.Family != "" {
		kept = string(body)
	}
	trace.SpanFromContext(ctx).SetAttributes(obs.AskedKey.String(table))
	upStart := time.Now()
	_, span := p.startStep(ctx, "sql "+table, kept)
	defer span.End()
	span.SetAttributes(
		attribute.String("adp.outcome", outcomeLabel(res)),
		attribute.String("adp.tier", res.Tier),
		attribute.Int("adp.interval_min", res.IntervalMin),
		attribute.Int("adp.span_min", res.SpanMin),
	)
	resp, err := p.client.Do(upReq)
	if err != nil {
		if !errors.Is(ctx.Err(), context.Canceled) {
			span.SetStatus(codes.Error, "ClickHouse can't be reached")
		}
		p.o.RecordUpstream(ctx, "upstream_unreachable", obs.UpstreamStats{TotalMs: msSince(reqStart)})
		p.o.Logger.LogAttrs(ctx, slog.LevelError, "upstream request failed",
			append(decisionAttrs(res), slog.Any("err", err), slog.Float64("total_ms", msSince(reqStart)))...)
		return echo.NewHTTPError(http.StatusBadGateway, "upstream unreachable")
	}
	defer func() { _ = resp.Body.Close() }()
	// UpstreamDur stays success-only so it remains a clean "successful upstream
	// response time" histogram; failed-request latency rides on RequestDur via the
	// error-outcome RecordUpstream calls above.
	if p.o.UpstreamDur != nil {
		p.o.UpstreamDur.Record(ctx, msSince(upStart)) // time-to-first-byte
	}

	// relay reads the body to EOF, which is what populates resp.Trailer; only
	// after it returns can the summary be read when CH sent it as a trailer.
	// When the client goes away mid-stream there is no summary to log.
	n, relayErr := p.relay(c, resp, res, rewritten)
	sum := parseCHSummary(headerOrTrailer(resp, "X-ClickHouse-Summary"))
	qid := headerOrTrailer(resp, "X-ClickHouse-Query-Id")
	span.SetAttributes(chSpanAttrs(resp.StatusCode, qid, sum, n)...)
	if resp.StatusCode >= http.StatusBadRequest {
		span.SetStatus(codes.Error, "ClickHouse answered "+strconv.Itoa(resp.StatusCode)+" "+resp.Header.Get("X-ClickHouse-Exception-Code"))
	}
	p.o.RecordUpstream(ctx, outcomeLabel(res), sum.stats(reqStart))
	if candidate {
		p.logQuery(ctx, sql, res, resp.StatusCode, qid, sum, n, reqStart, upStart)
	}
	return relayErr
}

// buildUpstream constructs the forwarded request: same method/path/query, copied
// headers (minus hop-by-hop) and the chosen body. The trace ID stays here: with one,
// ClickHouse writes a dozen rows of its own per question, which nothing reads.
// When guard is set, it asks ClickHouse to refuse a result larger than the
// configured passthrough row limit (the proxy never sees the rows itself).
func (p *Proxy) buildUpstream(ctx context.Context, in *http.Request, body []byte, rewritten, guard bool) (*http.Request, error) {
	target := *p.upstream
	target.Path = singleJoiningSlash(p.upstream.Path, in.URL.Path)
	target.RawQuery = in.URL.RawQuery
	if guard {
		target.RawQuery = withRowLimit(in.URL.RawQuery, p.cfg.PassthroughRowLimit)
	}

	out, err := http.NewRequestWithContext(ctx, in.Method, target.String(), bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	for k, vv := range in.Header {
		if hopHeaders[k] {
			continue
		}
		// A rewritten body is plaintext: its original framing no longer applies.
		if rewritten && (k == "Content-Encoding" || k == "Content-Length") {
			continue
		}
		out.Header[k] = append([]string(nil), vv...)
	}
	out.ContentLength = int64(len(body))
	return out, nil
}

// setOwnCreds signs in one of the proxy's own requests (GraphQL and readyz).
// Forwarded SQL never gets these: its sender brings its own login.
func (p *Proxy) setOwnCreds(req *http.Request) {
	if p.cfg.ClickHouse.User == "" {
		return
	}
	req.Header.Set("X-ClickHouse-User", p.cfg.ClickHouse.User)
	if p.cfg.ClickHouse.Password != "" {
		req.Header.Set("X-ClickHouse-Key", p.cfg.ClickHouse.Password)
	}
}

// relay copies upstream status + headers, stamps the x-adp-* decision headers,
// and streams the response body back verbatim. It returns the number of body
// bytes written to the client.
func (p *Proxy) relay(c echo.Context, resp *http.Response, res rewrite.Result, rewritten bool) (int64, error) {
	dst := c.Response()
	for k, vv := range resp.Header {
		if hopHeaders[k] {
			continue
		}
		for _, v := range vv {
			dst.Header().Add(k, v)
		}
	}
	h := dst.Header()
	h.Set("X-Adp-Rewritten", strconv.FormatBool(rewritten))
	if res.Outcome != "" {
		h.Set("X-Adp-Outcome", res.Outcome)
	}
	if res.Family != "" {
		h.Set("X-Adp-Family", res.Family)
	}
	if rewritten {
		h.Set("X-Adp-Tier", res.Tier)
		h.Set("X-Adp-Interval-Min", strconv.Itoa(res.IntervalMin))
		h.Set("X-Adp-Span-Min", strconv.Itoa(res.SpanMin))
		h.Set("X-Adp-Points-Est", strconv.Itoa(res.PointsEst))
	}

	dst.WriteHeader(resp.StatusCode)
	return io.Copy(dst, resp.Body)
}

// logQuery emits one structured line per rewrite candidate after the upstream
// exchange completes, carrying both the rewrite decision and the ClickHouse
// result figures. SQL is intentionally omitted here (it may carry sensitive
// predicates); only the fingerprint fields are logged at info. Full SQL is
// gated behind debug.
//
// A query that resolved to neither a family nor a table carries no fingerprint
// worth an info line — the ADO.NET clients open a fresh connection per query and
// each open issues its own `SELECT version(), timezone()`, so at info these would
// roughly double the log volume while saying nothing. They drop to debug; their
// metrics are recorded either way.
func (p *Proxy) logQuery(ctx context.Context, sql string, res rewrite.Result, status int, qid string, sum chSummary, respBytes int64, reqStart, upStart time.Time) {
	level := slog.LevelInfo
	switch {
	case res.Outcome == rewrite.OutcomeParseError:
		level = slog.LevelWarn
	case res.Family == "" && res.Table == "":
		level = slog.LevelDebug
	}
	if !p.o.Logger.Enabled(ctx, level) {
		return
	}
	attrs := append(decisionAttrs(res),
		slog.Int("status", status),
		slog.String("ch_query_id", qid),
		slog.Int64("read_rows", sum.ReadRows),
		slog.Int64("read_bytes", sum.ReadBytes),
		slog.Int64("total_rows_to_read", sum.TotalRowsToRead),
		slog.Int64("result_rows", sum.ResultRows),
		slog.Int64("result_bytes", sum.ResultBytes),
		slog.Int64("written_rows", sum.WrittenRows),
		slog.Int64("written_bytes", sum.WrittenBytes),
		slog.Float64("server_ms", sum.serverMs()),
		slog.Float64("upstream_ms", msSince(upStart)),
		slog.Float64("total_ms", msSince(reqStart)),
		slog.Int64("resp_bytes", respBytes),
	)
	p.o.Logger.LogAttrs(ctx, level, "query", attrs...)
	p.o.Logger.Debug("rewrite sql", "in", sql, "out", res.SQL)
}

// decisionAttrs is the rewrite-decision field set shared by the per-query log and
// the upstream-failure error logs, so a decision is never lost when the upstream
// call fails before logQuery would run.
func decisionAttrs(res rewrite.Result) []slog.Attr {
	return []slog.Attr{
		slog.String("outcome", res.Outcome),
		slog.String("family", res.Family),
		slog.String("table", res.Table),
		slog.String("tier", res.Tier),
		slog.Int("interval_min", res.IntervalMin),
		slog.Int("span_min", res.SpanMin),
		slog.Int("points_est", res.PointsEst),
		slog.Bool("rewritten", res.Changed),
		slog.String("reason", res.Reason),
	}
}

// chSummary holds the fields of ClickHouse's X-ClickHouse-Summary. present is
// false when no (or unparseable) summary was returned.
type chSummary struct {
	ReadRows        int64
	ReadBytes       int64
	WrittenRows     int64
	WrittenBytes    int64
	TotalRowsToRead int64
	ResultRows      int64
	ResultBytes     int64
	ElapsedNs       int64
	MemoryUsage     int64
	present         bool
}

// chSummaryWire mirrors the on-the-wire JSON. ClickHouse sends every value as a
// quoted string, but chInt also tolerates a bare number so a format change can't
// drop the whole summary.
type chSummaryWire struct {
	ReadRows        chInt `json:"read_rows"`
	ReadBytes       chInt `json:"read_bytes"`
	WrittenRows     chInt `json:"written_rows"`
	WrittenBytes    chInt `json:"written_bytes"`
	TotalRowsToRead chInt `json:"total_rows_to_read"`
	ResultRows      chInt `json:"result_rows"`
	ResultBytes     chInt `json:"result_bytes"`
	ElapsedNs       chInt `json:"elapsed_ns"`
	MemoryUsage     chInt `json:"memory_usage"`
}

// chInt parses a ClickHouse summary integer that may arrive as a quoted string
// (the documented format) or a bare JSON number. Empty, null, or unparseable
// values decode to 0 without error, so one odd field never drops the rest of the
// summary.
type chInt int64

func (n *chInt) UnmarshalJSON(b []byte) error {
	s := strings.Trim(string(b), `"`)
	if s == "" || s == "null" {
		*n = 0
		return nil
	}
	v, err := strconv.ParseInt(s, 10, 64)
	if err != nil {
		*n = 0
		return nil
	}
	*n = chInt(v)
	return nil
}

// parseCHSummary decodes an X-ClickHouse-Summary header/trailer value. An empty
// value or one that isn't a JSON object yields a zero chSummary with
// present=false. A missing elapsed_ns (older ClickHouse) just leaves ElapsedNs at 0.
func parseCHSummary(s string) chSummary {
	if s == "" {
		return chSummary{}
	}
	var w chSummaryWire
	if err := json.Unmarshal([]byte(s), &w); err != nil {
		return chSummary{}
	}
	return chSummary{
		ReadRows:        int64(w.ReadRows),
		ReadBytes:       int64(w.ReadBytes),
		WrittenRows:     int64(w.WrittenRows),
		WrittenBytes:    int64(w.WrittenBytes),
		TotalRowsToRead: int64(w.TotalRowsToRead),
		ResultRows:      int64(w.ResultRows),
		ResultBytes:     int64(w.ResultBytes),
		ElapsedNs:       int64(w.ElapsedNs),
		MemoryUsage:     int64(w.MemoryUsage),
		present:         true,
	}
}

// serverMs converts the ClickHouse server-side elapsed_ns to milliseconds.
func (s chSummary) serverMs() float64 { return float64(s.ElapsedNs) / 1e6 }

// stats projects the summary plus the proxy's own total timing into the
// leaf-safe obs.UpstreamStats the recorder consumes.
func (s chSummary) stats(reqStart time.Time) obs.UpstreamStats {
	return obs.UpstreamStats{
		ReadRows:   s.ReadRows,
		ReadBytes:  s.ReadBytes,
		ResultRows: s.ResultRows,
		ServerMs:   s.serverMs(),
		TotalMs:    msSince(reqStart),
		HasSummary: s.present,
	}
}

// headerOrTrailer reads key from the response header, falling back to the
// trailer. ClickHouse sends the summary as a header for buffered responses but
// as an HTTP trailer for streamed/chunked ones; trailers are only populated
// after the body is read to EOF.
func headerOrTrailer(resp *http.Response, key string) string {
	if v := resp.Header.Get(key); v != "" {
		return v
	}
	return resp.Trailer.Get(key)
}

// outcomeLabel is the metric outcome label: the rewrite outcome, or "forwarded"
// for non-candidate passthrough requests (which still get a duration data point).
func outcomeLabel(res rewrite.Result) string {
	if res.Outcome == "" {
		return "forwarded"
	}
	return res.Outcome
}

// msSince returns milliseconds elapsed since t, at microsecond resolution.
func msSince(t time.Time) float64 {
	return float64(time.Since(t).Microseconds()) / 1000.0
}

// chSpanAttrs builds the upstream span's ClickHouse attributes.
func chSpanAttrs(status int, qid string, sum chSummary, respBytes int64) []attribute.KeyValue {
	attrs := []attribute.KeyValue{
		attribute.Int("http.response.status_code", status),
		attribute.Int64("adp.response_bytes", respBytes),
	}
	if qid != "" {
		attrs = append(attrs, attribute.String("ch.query_id", qid))
	}
	if sum.present {
		attrs = append(attrs,
			attribute.Int64("ch.read_rows", sum.ReadRows),
			attribute.Int64("ch.read_bytes", sum.ReadBytes),
			attribute.Int64("ch.total_rows_to_read", sum.TotalRowsToRead),
			attribute.Int64("ch.result_rows", sum.ResultRows),
			attribute.Int64("ch.result_bytes", sum.ResultBytes),
			attribute.Int64("ch.written_rows", sum.WrittenRows),
			attribute.Int64("ch.written_bytes", sum.WrittenBytes),
			attribute.Float64("ch.server_ms", sum.serverMs()),
		)
	}
	return attrs
}

func (p *Proxy) healthz(c echo.Context) error {
	return c.String(http.StatusOK, "ok")
}

// readyz performs a cheap upstream liveness probe (SELECT 1). The probe is the
// proxy's own request, so it carries the proxy's own login — without it, it
// reports 503 against any authenticated ClickHouse.
func (p *Proxy) readyz(c echo.Context) error {
	ctx, cancel := context.WithTimeout(c.Request().Context(), 3*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, p.upstream.String(), strings.NewReader("SELECT 1"))
	if err != nil {
		return echo.NewHTTPError(http.StatusServiceUnavailable, "build probe")
	}
	p.setOwnCreds(req)
	resp, err := p.client.Do(req)
	if err != nil {
		return echo.NewHTTPError(http.StatusServiceUnavailable, "upstream unreachable")
	}
	defer func() { _ = resp.Body.Close() }()
	_, _ = io.Copy(io.Discard, resp.Body)
	if resp.StatusCode != http.StatusOK {
		return echo.NewHTTPError(http.StatusServiceUnavailable, "upstream not ready")
	}
	return c.String(http.StatusOK, "ready")
}

func (p *Proxy) tracer() trace.Tracer {
	if p.o.Tracer != nil {
		return p.o.Tracer
	}
	return otel.Tracer("adp-proxy")
}

// decodeBody returns the SQL string for a request body, transparently gunzipping
// when Content-Encoding says so. ok=false when the encoding is unsupported (the
// caller then forwards the original bytes without attempting a rewrite).
func decodeBody(raw []byte, encoding string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(encoding)) {
	case "", "identity":
		return string(raw), true
	case "gzip":
		zr, err := gzip.NewReader(bytes.NewReader(raw))
		if err != nil {
			return "", false
		}
		defer func() { _ = zr.Close() }()
		out, err := io.ReadAll(zr)
		if err != nil {
			return "", false
		}
		return string(out), true
	default:
		return "", false
	}
}

// withRowLimit merges ClickHouse result-size settings into a URL query string so
// the server throws once a result exceeds limit rows. Client-supplied values are
// left untouched (so an explicit max_result_rows always wins).
func withRowLimit(rawQuery string, limit int) string {
	q, err := url.ParseQuery(rawQuery)
	if err != nil {
		return rawQuery
	}
	if !q.Has("max_result_rows") {
		q.Set("max_result_rows", strconv.Itoa(limit))
	}
	if !q.Has("result_overflow_mode") {
		q.Set("result_overflow_mode", "throw")
	}
	return q.Encode()
}

func singleJoiningSlash(a, b string) string {
	aslash := strings.HasSuffix(a, "/")
	bslash := strings.HasPrefix(b, "/")
	switch {
	case aslash && bslash:
		return a + b[1:]
	case !aslash && !bslash:
		return a + "/" + b
	}
	return a + b
}
