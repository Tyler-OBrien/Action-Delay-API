// Package rewrite recognizes Grafana-issued ClickHouse time-series queries and
// transparently retargets them onto the optimal materialized-view tier and
// bucket interval for the dashboard's time range. Anything it cannot safely map
// is returned untouched — the rewriter is never allowed to break a query.
package rewrite

import (
	"maps"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"adp-proxy/internal/config"

	"github.com/AfterShip/clickhouse-sql-parser/parser"
)

// Outcome classifies what the rewriter did, for metrics/logging.
const (
	OutcomeRewritten   = "rewritten"
	OutcomePassthrough = "passthrough"
	OutcomeIneligible  = "ineligible"
	OutcomeParseError  = "parse_error"
)

// Result reports the rewriter's decision for one query.
type Result struct {
	SQL         string // rewritten SQL; only valid when Changed
	Changed     bool
	Outcome     string
	Family      string
	Table       string // resolved FROM table (plain-table SELECTs only)
	Tier        string
	IntervalMin int
	SpanMin     int
	PointsEst   int
	Reason      string
	Guard       bool // apply the upstream result-row cap (unrewritten SELECT)
}

// Rewriter holds the config plus precomputed lookup indexes.
type Rewriter struct {
	cfg     *config.Config
	tableTo map[string]tableRef     // table name -> family + tier id
	famIdx  map[string]*familyIndex // family name -> reverse metric maps
}

type tableRef struct {
	family *config.Family
	tierID string // "raw" or a tier key
}

type familyIndex struct {
	rawColMetric map[string]string  // raw column -> metric name
	aggColInfo   map[string]aggTerm // agg column -> (metric, op)
	countMetric  string             // metric name whose Count is set ("" if none)
	rawOnly      bool               // family has no MV tiers (interval-widen only)
}

type aggTerm struct {
	metric string
	op     string  // avg|min|max|median|quantile|count
	level  float64 // which quantile, for op quantile
}

// New builds a Rewriter and its indexes from validated config.
func New(cfg *config.Config) *Rewriter {
	r := &Rewriter{
		cfg:     cfg,
		tableTo: map[string]tableRef{},
		famIdx:  map[string]*familyIndex{},
	}
	for i := range cfg.Families {
		f := &cfg.Families[i]
		if f.GraphQLOnly {
			// Reads a table a routed family owns; indexing it would hijack
			// that table's passthrough queries.
			continue
		}
		r.tableTo[f.Raw.Table] = tableRef{family: f, tierID: "raw"}
		for id, t := range f.Tiers {
			if t.Table == "" {
				continue
			}
			r.tableTo[t.Table] = tableRef{family: f, tierID: id}
		}
		idx := &familyIndex{
			rawColMetric: map[string]string{},
			aggColInfo:   map[string]aggTerm{},
			rawOnly:      len(f.Tiers) == 0,
		}
		// Map order is random per process, and countMetric is a single slot —
		// without sorting, which metric a bare count() maps to would vary
		// between restarts once a family declares more than one.
		for _, name := range slices.Sorted(maps.Keys(f.Metrics)) {
			m := f.Metrics[name]
			if m.Raw != "" {
				idx.rawColMetric[m.Raw] = name
			}
			if m.Min != "" {
				idx.aggColInfo[m.Min] = aggTerm{metric: name, op: "min"}
			}
			if m.Max != "" {
				idx.aggColInfo[m.Max] = aggTerm{metric: name, op: "max"}
			}
			if m.Avg != "" {
				idx.aggColInfo[m.Avg] = aggTerm{metric: name, op: "avg"}
			}
			if m.Quantile != "" {
				idx.aggColInfo[m.Quantile] = aggTerm{metric: name, op: "median"}
			}
			if m.Count != "" {
				idx.aggColInfo[m.Count] = aggTerm{metric: name, op: "count"}
				idx.countMetric = name
			}
		}
		r.famIdx[f.Name] = idx
	}
	return r
}

var hintRe = regexp.MustCompile(`(?s)/\*\s*adp:(.*?)\*/`)

// paramRe matches a ClickHouse bound-parameter placeholder — {jobs:Array(String)},
// {startDateTime:DateTime} — as emitted by ADO.NET clients that bind via param_*
// query arguments rather than inlining literals.
var paramRe = regexp.MustCompile(`\{[A-Za-z_][A-Za-z0-9_]*:([A-Za-z0-9_]+(?:\([^{}]*\))?)\}`)

// pluralIntervalRe matches a plural INTERVAL unit — INTERVAL 5 MINUTES. ClickHouse
// accepts singular and plural interchangeably; clickhouse-sql-parser accepts only
// the singular form and fails the whole statement on the plural one.
var pluralIntervalRe = regexp.MustCompile(`(?i)(\bINTERVAL\s+(?:\d+|'[^']*'|"[^"]*"|[A-Za-z_][A-Za-z0-9_]*)\s+)(SECOND|MINUTE|HOUR|DAY|WEEK|MONTH|QUARTER|YEAR)S\b`)

// normalizeForParse makes a statement digestible by clickhouse-sql-parser without
// changing what it means. It returns the text to parse plus a flag marking the
// result unsafe to forward.
//
// Two normalizations, with different consequences:
//
//   - Plural INTERVAL units are folded to singular. This is semantically identical
//     in ClickHouse, and the rewriter re-emits the whole statement from the AST
//     anyway, so a query needing only this stays eligible for rewriting.
//   - Bound-parameter placeholders ({jobs:Array(String)}) are replaced with
//     type-compatible dummy literals. Their real values live in param_* query
//     arguments the rewriter never sees, so the parsed statement is NOT what the
//     client sent — hence unsafe=true, and Rewrite refuses to mark such a query
//     Changed. That invariant also makes a placeholder-shaped sequence inside a
//     string literal harmless: worst case it re-parses as something we decline.
//
// Without these, a parameterized query is a parse error — which loses table and
// family attribution AND skips the passthrough row guard, exactly backwards for
// the queries we understand least.
func normalizeForParse(sql string) (out string, unsafe bool) {
	out = sql
	if strings.ContainsRune(out, '{') {
		sub := paramRe.ReplaceAllStringFunc(out, func(m string) string {
			typ := strings.ToLower(paramRe.FindStringSubmatch(m)[1])
			switch {
			case strings.HasPrefix(typ, "array"):
				return "[]"
			case strings.HasPrefix(typ, "datetime"), typ == "date", typ == "date32":
				return "toDateTime(0)"
			case strings.HasPrefix(typ, "uint"), strings.HasPrefix(typ, "int"),
				strings.HasPrefix(typ, "float"), strings.HasPrefix(typ, "decimal"):
				return "0"
			default:
				return "''"
			}
		})
		if sub != out {
			out, unsafe = sub, true
		}
	}
	return foldPluralIntervals(out), unsafe
}

// foldPluralIntervals rewrites plural INTERVAL units to singular, skipping any
// match whose unit falls inside a string literal or quoted identifier.
//
// That exclusion is the whole point. This normalization is marked safe to
// forward, so unlike parameter substitution its output really does reach
// ClickHouse — and a blanket text replacement would silently edit a predicate
// like `run_info = 'INTERVAL 5 MINUTES'`, changing what the query matches. Only
// the unit's position is tested, so a legitimate `INTERVAL '3' HOURS` (whose
// unit sits outside the quoted operand) still normalizes.
func foldPluralIntervals(sql string) string {
	matches := pluralIntervalRe.FindAllStringSubmatchIndex(sql, -1)
	if len(matches) == 0 {
		return sql
	}
	lits := literalRanges(sql)

	var b strings.Builder
	b.Grow(len(sql))
	last := 0
	for _, m := range matches {
		// m[4]:m[5] is the unit group; the trailing "S" sits outside it, so
		// emitting the group alone is what makes the unit singular.
		if inRanges(lits, m[4]) {
			continue
		}
		b.WriteString(sql[last:m[0]])
		b.WriteString(sql[m[2]:m[3]])
		b.WriteString(sql[m[4]:m[5]])
		last = m[1]
	}
	b.WriteString(sql[last:])
	return b.String()
}

// literalRanges returns the byte ranges covered by string literals and quoted
// identifiers, so a textual rewrite can leave their contents alone.
func literalRanges(sql string) [][2]int {
	var out [][2]int
	for i := 0; i < len(sql); {
		q := sql[i]
		if q != '\'' && q != '"' && q != '`' {
			i++
			continue
		}
		start := i
		i++
		for i < len(sql) {
			// Backslash escapes apply inside string literals.
			if q == '\'' && sql[i] == '\\' {
				i += 2
				continue
			}
			if sql[i] == q {
				// A doubled quote is an escaped quote, not a terminator.
				if i+1 < len(sql) && sql[i+1] == q {
					i += 2
					continue
				}
				i++
				break
			}
			i++
		}
		if i > len(sql) {
			i = len(sql)
		}
		out = append(out, [2]int{start, i})
	}
	return out
}

func inRanges(ranges [][2]int, pos int) bool {
	for _, r := range ranges {
		if pos >= r[0] && pos < r[1] {
			return true
		}
	}
	return false
}

type hints struct {
	maxPoints int
	tier      string
}

func parseHints(sql string) hints {
	h := hints{}
	m := hintRe.FindStringSubmatch(sql)
	if m == nil {
		return h
	}
	for _, tok := range strings.FieldsFunc(m[1], func(r rune) bool { return r == ' ' || r == ',' || r == '\t' || r == '\n' }) {
		kv := strings.SplitN(tok, "=", 2)
		if len(kv) != 2 {
			continue
		}
		switch strings.TrimSpace(kv[0]) {
		case "max_points":
			if n, err := strconv.Atoi(strings.TrimSpace(kv[1])); err == nil && n > 0 {
				h.maxPoints = n
			}
		case "tier":
			h.tier = strings.TrimSpace(kv[1])
		}
	}
	return h
}

// Rewrite parses, recognizes and (if safe) retargets a single SELECT. On any
// error, unsupported construct, or no-op decision it returns Changed=false and
// the caller forwards the original body unchanged.
func (r *Rewriter) Rewrite(sql string) (res Result) {
	res.Outcome = OutcomePassthrough
	defer func() {
		if rec := recover(); rec != nil {
			// Guard stays on. Every other failure path in transform forwards
			// with the row cap applied; a panic is the least understood failure
			// of all, so it must not be the one case that forwards uncapped.
			res = Result{Outcome: OutcomeParseError, Guard: true, Reason: "panic during rewrite"}
		}
	}()

	h := parseHints(sql)
	maxPoints := r.cfg.MaxPoints
	if r.cfg.HonorQueryHints && h.maxPoints > 0 {
		maxPoints = h.maxPoints
	}
	forceTier := ""
	if r.cfg.HonorQueryHints {
		forceTier = h.tier
	}

	parseSQL, substituted := normalizeForParse(sql)

	p := parser.NewParser(parseSQL)
	stmts, err := p.ParseStmts()
	if err != nil || len(stmts) != 1 {
		res.Reason = "unparseable or multi-statement"
		if err != nil {
			res.Outcome = OutcomeParseError
		}
		return res
	}
	sq, ok := stmts[0].(*parser.SelectQuery)
	if !ok {
		res.Reason = "not a SELECT"
		return res
	}
	res = r.transform(sq, maxPoints, forceTier)

	if substituted {
		if res.Changed {
			// The statement was parsed from text the client never sent, so its
			// mutated form must never go upstream — the dummy literals would
			// replace the real bound values. Keep the classification (family and
			// table drive the logs and the row guard) but drop the rewrite.
			res = Result{
				Outcome: OutcomePassthrough,
				Guard:   true,
				Family:  res.Family,
				Table:   res.Table,
				Reason:  "query binds parameters the proxy cannot substitute",
			}
		} else if res.Reason == "could not resolve concrete time range" || res.Reason == "non-positive span" {
			// The dummy timestamps, not the client's query, are why the range
			// looks empty. Say so rather than reporting a span never sent.
			res.Reason = "time range bound as a parameter, not visible to the proxy"
		}
	}
	return res
}

func (r *Rewriter) transform(sq *parser.SelectQuery, maxPoints int, forceTier string) Result {
	// Every path here is a SELECT; guard all of them unless we rewrite (bounded by
	// maxPoints) or the FROM is an introspection schema (Grafana metadata queries).
	res := Result{Outcome: OutcomePassthrough, Guard: true}

	// Unions / CTEs introduce additional selects we don't independently retarget.
	if sq.UnionAll != nil || sq.UnionDistinct != nil || sq.Except != nil || sq.With != nil {
		res.Reason = "union/CTE not supported"
		return res
	}

	tableIdent, db, ok := plainTableIdent(sq)
	if !ok {
		res.Reason = "from is not a plain table"
		return res
	}
	res.Table = tableIdent.Name
	if isIntrospectionSchema(db) {
		res.Guard = false
	}
	ref, ok := r.tableTo[tableIdent.Name]
	if !ok {
		res.Reason = "table not in a configured family"
		return res
	}
	fam := ref.family
	idx := r.famIdx[fam.Name]
	res.Family = fam.Name

	curAgg := ref.tierID != "raw"
	curTimeCol := fam.Raw.TimeCol
	curTable := fam.Raw.Table
	if curAgg {
		curTimeCol = fam.Tiers[ref.tierID].TimeCol
		curTable = fam.Tiers[ref.tierID].Table
	}

	// Find exactly one time bucket over the current time column.
	bkt, ok := findBucket(sq.SelectItems, curTimeCol)
	if !ok {
		res.Reason = "no recognizable time bucket"
		return res
	}

	// Extract [from,to] seconds from the WHERE conjuncts.
	fromSec, toSec, ok := timeBounds(sq.Where, curTimeCol)
	if !ok {
		res.Reason = "could not resolve concrete time range"
		return res
	}
	spanMin := int((toSec - fromSec) / 60)
	if spanMin <= 0 {
		res.Reason = "non-positive span"
		return res
	}
	res.SpanMin = spanMin

	// Classify every projected column.
	type aggItem struct {
		item *parser.SelectItem
		term aggTerm
	}
	var aggs []aggItem
	// A dimension the rollups group by but leave out of their sorting key cannot
	// be answered from an MV: AggregatingMergeTree collapses its distinct values.
	// Grouping by one forces the raw table, exactly as the GraphQL resolver does.
	rawOnlyDim := ""
	for _, item := range sq.SelectItems {
		if item == bkt.item {
			continue
		}
		if id, isID := item.Expr.(*parser.Ident); isID && slices.Contains(fam.Dimensions, id.Name) {
			if fam.IsRawOnlyDimension(id.Name) {
				rawOnlyDim = id.Name
			}
			continue
		}
		if fn, index, isFn := aggFuncOf(item.Expr); isFn {
			if term, ok := classifyAgg(fn, index, fam, idx); ok {
				aggs = append(aggs, aggItem{item, term})
				continue
			}
		}
		res.Reason = "unmappable projection"
		return res
	}
	if len(aggs) == 0 {
		res.Reason = "no recognized aggregate"
		return res
	}

	// run_status eligibility (MVs are filtered to deployedFilter).
	hasDeployedEq, statusOther := statusFacts(sq.Where, fam.Raw.DeployedFilter)

	// Tier + interval selection.
	var choice TierChoice
	switch {
	case len(fam.Tiers) == 0:
		// Raw-only family: stay on the raw table, just widen the bucket. No
		// ladder, no MV, so forceTier hints don't apply.
		choice = RawOnlyChoice(spanMin, maxPoints)
	case rawOnlyDim != "":
		// Same path, for a different reason: no rollup can answer this grouping
		// correctly, so a tier hint must not override it either.
		choice = RawOnlyChoice(spanMin, maxPoints)
		res.Reason = "grouped by " + rawOnlyDim + ", which the rollups cannot answer"
	default:
		choice = PickDataSet(r.cfg.IntervalLadder, float64(spanMin), maxPoints)
		if forceTier != "" {
			choice = r.forcedChoice(forceTier, spanMin, maxPoints)
		}
	}
	tgtAgg := fam.Prepared(choice.TierID)

	// MV eligibility guard: a Deployed-only MV cannot serve a raw query that
	// isn't exactly Deployed-scoped. Fall back to the raw table instead.
	if tgtAgg && fam.Raw.DeployedFilter != "" {
		eligible := curAgg || (hasDeployedEq && !statusOther)
		if !eligible {
			res.Outcome = OutcomeIneligible
			res.Reason = "run_status filter incompatible with Deployed-only MV"
			choice = r.rawChoice(spanMin, maxPoints)
			tgtAgg = false
		}
	}

	tgtTable, tgtTimeCol, tgtInterval := ResolveTier(fam, choice)
	res.Tier = choice.TierID
	res.IntervalMin = tgtInterval
	if tgtInterval > 0 {
		res.PointsEst = spanMin / tgtInterval
	}

	changed := tgtTable != curTable || tgtTimeCol != curTimeCol || tgtInterval != bkt.minutes || tgtAgg != curAgg
	if !changed {
		res.Reason = "already optimal"
		return res
	}

	// --- apply mutations ---
	tableIdent.Name = tgtTable

	if curTimeCol != tgtTimeCol {
		renameIdent(sq, curTimeCol, tgtTimeCol)
	}
	applyInterval(sq, tgtTimeCol, tgtInterval)

	if tgtAgg != curAgg {
		for _, a := range aggs {
			// Preserve the original output column name.
			if a.item.Alias == nil {
				a.item.Alias = &parser.Ident{Name: parser.Format(a.item.Expr), QuoteType: parser.BackTicks}
			}
			a.item.Expr = renderAgg(a.term, fam, tgtAgg)
		}
		if fam.Raw.DeployedFilter != "" {
			if curAgg && !tgtAgg {
				addStatusFilter(sq, fam.Raw.DeployedFilter)
			} else if !curAgg && tgtAgg {
				dropStatusFilter(sq, fam.Raw.DeployedFilter)
			}
		}
	}

	res.SQL = parser.Format(sq)
	res.Changed = true
	res.Outcome = OutcomeRewritten
	res.Guard = false
	return res
}

// isIntrospectionSchema reports whether a database qualifier names a ClickHouse
// metadata schema. Grafana issues large SELECTs against these for datasource
// introspection, so they must never be capped by the passthrough row guard.
func isIntrospectionSchema(db string) bool {
	switch strings.ToLower(db) {
	case "system", "information_schema":
		return true
	}
	return false
}

// forcedChoice is for a query whose hint names the tier it wants.
func (r *Rewriter) forcedChoice(tier string, spanMin, maxPoints int) TierChoice {
	if tier == "raw" {
		return r.rawChoice(spanMin, maxPoints)
	}
	var choice TierChoice
	for _, e := range r.cfg.IntervalLadder {
		if e.Tier != tier {
			continue
		}
		// The first that fits, or else the widest of that tier.
		choice = TierChoice{TierID: e.Tier, IntervalMin: e.Minutes}
		if spanMin/e.Minutes <= maxPoints {
			break
		}
	}
	if choice.TierID == "" {
		return PickDataSet(r.cfg.IntervalLadder, float64(spanMin), maxPoints)
	}
	return choice
}

// rawChoice is for a query only the raw table can answer. That table serves every
// width on the ladder, whichever tier the ladder names for it.
func (r *Rewriter) rawChoice(spanMin, maxPoints int) TierChoice {
	return TierChoice{TierID: "raw", IntervalMin: PickDataSet(r.cfg.IntervalLadder, float64(spanMin), maxPoints).IntervalMin}
}
