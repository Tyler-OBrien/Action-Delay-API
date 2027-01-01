package gql

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"slices"
	"sync/atomic"
	"time"

	"adp-proxy/internal/config"
	"adp-proxy/internal/rewrite"

	"github.com/graphql-go/graphql"
)

// Executor runs one generated statement against ClickHouse and returns the raw
// response body. It is an interface so this package can be tested without a
// server, and so the proxy keeps a single place that talks upstream.
type Executor interface {
	// Query runs q.SQL and returns ClickHouse's JSON-format response body, which it
	// reads with q.Read. An error of q.Read goes to the caller as it is.
	Query(ctx context.Context, q Question) ([]byte, error)
}

// Question is one generated statement. SQL, MaxRows and Read change the
// answer, the rest is for the log and the traces.
type Question struct {
	SQL     string
	MaxRows int // enforced by ClickHouse, which errors rather than truncating
	Read    func(io.Reader) ([]byte, error)

	Field       string // the GraphQL field, such as perfLocations
	Table       string
	Tier        string
	IntervalMin int
	SpanMin     int
}

// Resolver holds the dependencies shared by every generated field.
type Resolver struct {
	cfg  *config.Config
	exec Executor
}

func NewResolver(cfg *config.Config, exec Executor) *Resolver {
	return &Resolver{cfg: cfg, exec: exec}
}

// chResponse is the envelope ClickHouse returns for FORMAT JSON.
type chResponse struct {
	Data []map[string]any `json:"data"`
}

func (r *Resolver) resolveFamily(p graphql.ResolveParams, plan *familyPlan) (any, error) {
	from, to, err := timeRange(p, r.cfg)
	if err != nil {
		return nil, err
	}
	spanMin := int(to.Sub(from) / time.Minute)
	maxPoints := clampMaxPoints(intArg(p, "maxPoints", defaultMaxPoints(r.cfg)), r.cfg)

	fields := requestedFields(p, "points")
	filters := map[string][]string{}
	for f := range plan.dimField {
		vals, given := stringsArg(p, f)
		if given {
			filters[f] = vals
		}
	}

	// The same ladder the rewriter uses — see rewrite.PickDataSet. Raw-only
	// families have no rollup to escalate to, so they only widen the bucket.
	// A dimension the rollups cannot group correctly forces the same path: the
	// raw table with a span-derived bucket, which stays bounded at any range
	// where snapping to a ladder rung would not.
	var choice rewrite.TierChoice
	switch {
	case plan.rawOnly, usesRawOnlyDimension(plan, fields, filters):
		choice = rewrite.RawOnlyChoice(spanMin, maxPoints)
	default:
		choice = rewrite.PickDataSet(r.cfg.IntervalLadder, float64(spanMin), maxPoints)
	}
	table, timeCol, intervalMin := rewrite.ResolveTier(plan.fam, choice)
	if daily, _ := p.Args["daily"].(bool); daily {
		if int(to.Sub(from).Hours()/24)+2 > r.cfg.GraphQL.MaxPoints {
			return nil, fmt.Errorf("daily buckets exceed maximum points")
		}
		intervalMin = 1440
	}
	agg := plan.fam.Prepared(choice.TierID)

	// An explicitly empty filter list matches nothing, so the result is known
	// without asking ClickHouse. Skipping the round trip also avoids the raw
	// scan that a cleared filter on a raw-only dimension would otherwise force.
	for _, vals := range filters {
		if len(vals) == 0 {
			return map[string]any{
				"tier":            choice.TierID,
				"intervalMinutes": intervalMin,
				"table":           table,
				"points":          []any{},
			}, nil
		}
	}

	// A query that selects no points at all wants only the tier decision —
	// which this resolver has already made, so there is nothing to ask
	// ClickHouse for.
	if len(fields) == 0 {
		return map[string]any{
			"tier":            choice.TierID,
			"intervalMinutes": intervalMin,
			"table":           table,
			"points":          []any{},
		}, nil
	}

	q, err := buildFamilySQL(plan, fields, filters, from.Unix(), to.Unix(), table, timeCol, intervalMin, agg)
	if err != nil {
		return nil, err
	}
	q.tier = choice.TierID

	points, err := r.run(p.Context, Question{SQL: q.sql, Field: p.Info.FieldName,
		Table: q.table, Tier: q.tier, IntervalMin: q.intervalMin, SpanMin: spanMin})
	if err != nil {
		return nil, err
	}
	for _, pt := range points {
		t, ok := pt["t"]
		if !ok {
			continue
		}
		parsed, err := parseCHTime(t)
		if err != nil {
			return nil, err
		}
		pt["time"] = parsed
		delete(pt, "t")
	}
	return map[string]any{
		"tier":            q.tier,
		"intervalMinutes": q.intervalMin,
		"table":           q.table,
		"points":          points,
	}, nil
}

func (r *Resolver) resolveGeneric(p graphql.ResolveParams, tables map[string]*genericPlan) (any, error) {
	name, _ := p.Args["name"].(string)
	g, ok := tables[name]
	if !ok {
		// Naming the allowed set turns a typo into a self-correcting error
		// without revealing anything not already in the field description.
		return nil, fmt.Errorf("unknown table %q; allowed: %v", name, sortedTableNames(tables))
	}
	from, to, err := timeRange(p, r.cfg)
	if err != nil {
		return nil, err
	}
	limit := intArg(p, "limit", 1000)
	if limit > g.maxLimit {
		limit = g.maxLimit
	}
	if limit < 1 {
		limit = 1
	}

	rows, err := r.run(p.Context, Question{SQL: buildGenericSQL(g, from.Unix(), to.Unix(), limit), Field: p.Info.FieldName,
		Table: g.table, Tier: "raw", SpanMin: int(to.Sub(from) / time.Minute)})
	if err != nil {
		return nil, err
	}
	return map[string]any{
		"table":   g.table,
		"columns": genericColumns(g),
		"rows":    rows,
	}, nil
}

func (r *Resolver) run(ctx context.Context, q Question) ([]map[string]any, error) {
	q.MaxRows = r.cfg.GraphQL.MaxRows
	use, _ := ctx.Value(usageKey{}).(*usage)
	if use == nil {
		return nil, errors.New("a question outside of a request")
	}
	if use.rowsLeft <= 0 {
		return nil, fmt.Errorf("one request can return %d rows in total; ask for fewer points or send several requests", r.cfg.GraphQL.MaxRequestRows)
	}
	q.MaxRows = min(q.MaxRows, use.rowsLeft)
	q.Read = func(body io.Reader) ([]byte, error) { return use.read(body, r.cfg.GraphQL.MaxAnswerBytes) }
	body, err := r.exec.Query(use.visitor, q)
	if err != nil {
		return nil, err
	}
	var resp chResponse
	if err := json.Unmarshal(body, &resp); err != nil {
		return nil, fmt.Errorf("decode clickhouse response: %w", err)
	}
	use.rowsLeft -= len(resp.Data)
	return resp.Data, nil
}

// What a caller is told when an answer goes over a limit while it is read.
var (
	ErrBusy     = errors.New("too many large requests at the moment; try again in a few seconds")
	ErrTooLarge = errors.New("the answer is too large; ask for fewer points or fields, or a shorter time")
	// These come from ClickHouse, which ends the question.
	ErrTooManyRows = errors.New("the answer has too many rows; ask for fewer jobs or places, fewer points, or a shorter time")
	ErrTooSlow     = errors.New("the question took too long; ask for a shorter time, or fewer jobs or places")
)

type usageKey struct{}

// usage is what one request has taken so far. graphql-go resolves root fields one
// after another, so only held, which all requests share, has to be atomic.
type usage struct {
	visitor  context.Context // ends when the visitor leaves or the time is over
	rowsLeft int
	mine     int64
	free     int64         // of these, this many count only for this request
	held     *atomic.Int64 // the rest counts for all requests together
	maxHeld  int64
}

// read reads an answer and counts it while it arrives, so that many at once can't
// fill the memory before they are counted. It doesn't wait for room: two requests
// that each hold a part could wait for each other. An answer that is refused is thrown
// away, so it no longer counts.
func (u *usage) read(body io.Reader, most int64) ([]byte, error) {
	before := u.mine
	raw, err := io.ReadAll(io.LimitReader(counted{body, u}, most+1))
	if err == nil && int64(len(raw)) > most {
		err = ErrTooLarge
	}
	if err != nil {
		shared := u.shared()
		u.mine = before
		u.held.Add(u.shared() - shared)
		return nil, err
	}
	return raw, nil
}

type counted struct {
	io.Reader
	use *usage
}

func (c counted) Read(p []byte) (int, error) {
	n, err := c.Reader.Read(p)
	if !c.use.hold(n) {
		return 0, ErrBusy
	}
	return n, err
}

// hold counts bytes, and says whether there was room for them.
func (u *usage) hold(bytes int) bool {
	before := u.shared()
	u.mine += int64(bytes)
	if more := u.shared() - before; more > 0 && u.held.Add(more) > u.maxHeld {
		u.held.Add(-more)
		u.mine -= int64(bytes)
		return false
	}
	return true
}

func (u *usage) shared() int64 { return max(0, u.mine-u.free) }

func (u *usage) release() { u.held.Add(-u.shared()) }

// ---- argument handling ----

func timeRange(p graphql.ResolveParams, cfg *config.Config) (from, to time.Time, err error) {
	from, _ = p.Args["from"].(time.Time)
	to, _ = p.Args["to"].(time.Time)
	if from.IsZero() || to.IsZero() {
		return from, to, fmt.Errorf("from and to are required")
	}
	if !to.After(from) {
		return from, to, fmt.Errorf("to must be after from")
	}
	if maxSpan := time.Duration(cfg.GraphQL.MaxSpanDays) * 24 * time.Hour; to.Sub(from) > maxSpan {
		// Reported in days because that is the unit the limit is expressed in;
		// time.Duration would render a multi-year span as thousands of hours.
		return from, to, fmt.Errorf("range of %d days exceeds the %d-day maximum",
			int(to.Sub(from).Hours()/24), cfg.GraphQL.MaxSpanDays)
	}
	return from, to, nil
}

// clampMaxPoints silently caps rather than rejecting: a caller asking for more
// resolution than the server allows still wants the data.
func clampMaxPoints(v int, cfg *config.Config) int {
	if v > cfg.GraphQL.MaxPoints {
		return cfg.GraphQL.MaxPoints
	}
	if v < 1 {
		return 1
	}
	return v
}

func intArg(p graphql.ResolveParams, name string, def int) int {
	if v, ok := p.Args[name].(int); ok {
		return v
	}
	return def
}

// stringsArg reports the values of a list argument and whether it was supplied
// at all. The distinction matters: an explicitly empty list means "match
// nothing", not "no filter" — a cleared Grafana multi-select must not silently
// widen to every value.
func stringsArg(p graphql.ResolveParams, name string) ([]string, bool) {
	v, present := p.Args[name]
	if !present || v == nil {
		return nil, false
	}
	raw, ok := v.([]any)
	if !ok {
		return nil, false
	}
	out := make([]string, 0, len(raw))
	for _, x := range raw {
		if s, ok := x.(string); ok {
			out = append(out, s)
		}
	}
	return out, true
}

// usesRawOnlyDimension reports whether the query touches a dimension the rollup
// tiers cannot answer correctly, whether by grouping on it or filtering by it.
func usesRawOnlyDimension(plan *familyPlan, fields []string, filters map[string][]string) bool {
	if len(plan.rawOnlyField) == 0 {
		return false
	}
	for _, f := range fields {
		if plan.rawOnlyField[f] {
			return true
		}
	}
	for f := range filters {
		if plan.rawOnlyField[f] {
			return true
		}
	}
	return false
}

// chTimeFormats are the shapes ClickHouse renders a bucket timestamp in: plain
// DateTime, DateTime64 with fractional seconds, and the ISO form.
var chTimeFormats = []string{
	"2006-01-02 15:04:05",
	"2006-01-02 15:04:05.000",
	"2006-01-02 15:04:05.000000",
	"2006-01-02 15:04:05.000000000",
	time.RFC3339,
	time.RFC3339Nano,
}

// parseCHTime converts a ClickHouse timestamp into a time.Time for the Time
// scalar. It reports failure rather than passing the value through: `time` is
// non-null, so a value the scalar cannot serialize does not degrade to one bad
// field — it nulls the entire response. Better to say which format was
// unexpected.
func parseCHTime(v any) (time.Time, error) {
	s, ok := v.(string)
	if !ok {
		return time.Time{}, fmt.Errorf("unexpected bucket timestamp %T", v)
	}
	for _, f := range chTimeFormats {
		if t, err := time.Parse(f, s); err == nil {
			return t.UTC(), nil
		}
	}
	return time.Time{}, fmt.Errorf("unrecognized bucket timestamp %q", s)
}

func sortedTableNames(m map[string]*genericPlan) []string {
	return slices.Sorted(maps.Keys(m))
}
