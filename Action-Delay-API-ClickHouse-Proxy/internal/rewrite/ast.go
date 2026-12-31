package rewrite

import (
	"fmt"
	"reflect"
	"strconv"
	"strings"

	"adp-proxy/internal/config"

	"github.com/AfterShip/clickhouse-sql-parser/parser"
)

// ---- node constructors ----

func ident(name string) *parser.Ident { return &parser.Ident{Name: name, QuoteType: parser.Unquoted} }

// newQuantileMerge builds `quantilesMerge(<levels>)(col)[n]`, which reads one
// level out of a quantiles state, or `quantilesBFloat16Merge` for a family whose
// rollups hold that kind. The two states aren't interchangeable, and the levels
// have to be the ones the rollup was built with, so both come from the family.
// The result is an Array(Float64), indexed to the position of the level.
func newQuantileMerge(fam *config.Family, col string, level float64) parser.Expr {
	// ObjectParams with an ArrayParamList is the `[…]` subscript.
	return &parser.ObjectParams{
		Object: parametricAgg(fam.QuantileMerge(), QuantileLevelStrings(fam), col),
		Params: &parser.ArrayParamList{Items: &parser.ColumnExprList{Items: []parser.Expr{numLit(fam.QuantileIndex(level))}}},
	}
}

// parametricAgg builds `name(params)(col)`: this parser keeps the parameters in
// Params.Items and the column in Params.ColumnArgList.
func parametricAgg(name string, params []string, col string) *parser.FunctionExpr {
	items := make([]parser.Expr, 0, len(params))
	for _, p := range params {
		items = append(items, &parser.NumberLiteral{Literal: p, Base: 10})
	}
	return &parser.FunctionExpr{
		Name: ident(name),
		Params: &parser.ParamExprList{
			Items:         &parser.ColumnExprList{Items: items},
			ColumnArgList: &parser.ColumnArgList{Items: []parser.Expr{ident(col)}},
		},
	}
}

func levelString(level float64) string { return strconv.FormatFloat(level, 'g', -1, 64) }

// QuantileLevelStrings renders a family's quantile levels the way ClickHouse
// prints them, so the AST and the GraphQL SQL builder agree byte for byte.
func QuantileLevelStrings(fam *config.Family) []string {
	out := make([]string, 0, len(fam.QuantileLevels))
	for _, l := range fam.QuantileLevels {
		out = append(out, levelString(l))
	}
	return out
}

// QuantileMergeSQL renders the expression that reads one level out of a rollup's
// quantile column; callers must check fam.QuantileIndex(level) first.
func QuantileMergeSQL(fam *config.Family, col string, level float64) string {
	return fmt.Sprintf("%s(%s)(%s)[%d]",
		fam.QuantileMerge(), strings.Join(QuantileLevelStrings(fam), ", "), col, fam.QuantileIndex(level))
}

func newAgg(name string, argCols ...string) *parser.FunctionExpr {
	items := make([]parser.Expr, 0, len(argCols))
	for _, c := range argCols {
		items = append(items, ident(c))
	}
	return &parser.FunctionExpr{
		Name:   ident(name),
		Params: &parser.ParamExprList{Items: &parser.ColumnExprList{Items: items}},
	}
}

// ---- table extraction ----

// plainTableIdent returns the table-name Ident (and its database qualifier, "" if
// none) when FROM is a single bare table (optionally db-qualified, optionally
// FINAL), else ok=false.
func plainTableIdent(sq *parser.SelectQuery) (tbl *parser.Ident, db string, ok bool) {
	if sq.From == nil {
		return nil, "", false
	}
	jte, ok := sq.From.Expr.(*parser.JoinTableExpr)
	if !ok || jte.Table == nil {
		return nil, "", false
	}
	te := jte.Table
	if te.Alias != nil {
		return nil, "", false
	}
	ti, ok := te.Expr.(*parser.TableIdentifier)
	if !ok || ti.Table == nil {
		return nil, "", false
	}
	if ti.Database != nil {
		db = ti.Database.Name
	}
	return ti.Table, db, true
}

// ---- time bucket recognition ----

type bucketRef struct {
	item    *parser.SelectItem
	fn      *parser.FunctionExpr
	minutes int
}

// fixedBuckets maps the toStartOf* convenience helpers to their bucket size.
var fixedBuckets = map[string]int{
	"tostartofminute":         1,
	"tostartoffiveminute":     5,
	"tostartoffiveminutes":    5,
	"tostartoftenminutes":     10,
	"tostartoffifteenminutes": 15,
	"tostartofhour":           60,
	"tostartofday":            1440,
	"tostartofweek":           10080,
}

// bucketOf classifies a FunctionExpr as a time bucket over timeCol, with its size
// in whole minutes. Anything else (30 seconds, a month, a size that isn't a
// constant) isn't a bucket this package can widen, so its query stays as it is.
func bucketOf(fn *parser.FunctionExpr, timeCol string) (minutes int, ok bool) {
	name := strings.ToLower(fn.Name.Name)
	args := paramItems(fn)
	if len(args) == 0 {
		return 0, false
	}
	col, isID := unwrap(args[0]).(*parser.Ident)
	if !isID || col.Name != timeCol {
		return 0, false
	}
	if name == "tostartofinterval" {
		if len(args) < 2 {
			return 0, false
		}
		iv, isIv := unwrap(args[1]).(*parser.IntervalExpr)
		if !isIv {
			return 0, false
		}
		m := intervalMinutes(iv)
		return m, m > 0
	}
	if m, isFixed := fixedBuckets[name]; isFixed {
		return m, true
	}
	return 0, false
}

func findBucket(items []*parser.SelectItem, timeCol string) (bucketRef, bool) {
	for _, item := range items {
		if fn, ok := item.Expr.(*parser.FunctionExpr); ok {
			if m, ok := bucketOf(fn, timeCol); ok {
				return bucketRef{item: item, fn: fn, minutes: m}, true
			}
		}
	}
	return bucketRef{}, false
}

// intervalMinutes converts an INTERVAL n <unit> to whole minutes, or 0.
func intervalMinutes(iv *parser.IntervalExpr) int {
	n, ok := constInt(iv.Expr)
	if !ok || iv.Unit == nil {
		return 0
	}
	switch strings.ToLower(strings.TrimSuffix(iv.Unit.Name, "s")) {
	case "second":
		if n%60 != 0 {
			return 0
		}
		return n / 60
	case "minute":
		return n
	case "hour":
		return n * 60
	case "day":
		return n * 1440
	case "week":
		return n * 10080
	}
	return 0
}

// applyInterval rewrites every time bucket over timeCol to use intervalMin,
// normalizing convenience helpers into toStartOfInterval(timeCol, INTERVAL n MINUTE).
func applyInterval(sq *parser.SelectQuery, timeCol string, intervalMin int) {
	walk(reflect.ValueOf(sq), func(n any) {
		fn, ok := n.(*parser.FunctionExpr)
		if !ok {
			return
		}
		if _, ok := bucketOf(fn, timeCol); !ok {
			return
		}
		col := unwrap(paramItems(fn)[0]).(*parser.Ident)
		iv := &parser.IntervalExpr{IntervalPos: 1, Expr: numLit(intervalMin), Unit: ident("MINUTE")}
		fn.Name = ident("toStartOfInterval")
		fn.Params = &parser.ParamExprList{Items: &parser.ColumnExprList{Items: []parser.Expr{col, iv}}}
	})
}

func numLit(n int) *parser.NumberLiteral {
	return &parser.NumberLiteral{Literal: strconv.Itoa(n), Base: 10}
}

// ---- time-range extraction ----

func timeBounds(where *parser.WhereClause, timeCol string) (from, to int64, ok bool) {
	if where == nil {
		return 0, 0, false
	}
	var haveFrom, haveTo bool
	for _, c := range flattenAnd(where.Expr) {
		switch e := c.(type) {
		case *parser.BetweenClause:
			if id, isID := unwrap(e.Expr).(*parser.Ident); isID && id.Name == timeCol {
				if f, ok := datetimeSeconds(e.Between); ok {
					from, haveFrom = f, true
				}
				if t, ok := datetimeSeconds(e.And); ok {
					to, haveTo = t, true
				}
			}
		case *parser.BinaryOperation:
			op := string(e.Operation)
			lid, lIsID := unwrap(e.LeftExpr).(*parser.Ident)
			rid, rIsID := unwrap(e.RightExpr).(*parser.Ident)
			var lit parser.Expr
			flip := false
			if lIsID && lid.Name == timeCol {
				lit = e.RightExpr
			} else if rIsID && rid.Name == timeCol {
				lit = e.LeftExpr
				flip = true
			} else {
				continue
			}
			v, vok := datetimeSeconds(lit)
			if !vok {
				continue
			}
			lower := op == ">=" || op == ">"
			if flip {
				lower = op == "<=" || op == "<"
			}
			if lower {
				from, haveFrom = v, true
			} else {
				to, haveTo = v, true
			}
		}
	}
	return from, to, haveFrom && haveTo
}

// datetimeSeconds extracts a unix-second value from a datetime literal expr.
func datetimeSeconds(expr parser.Expr) (int64, bool) {
	fn, ok := unwrap(expr).(*parser.FunctionExpr)
	if !ok {
		return 0, false
	}
	n, ok := firstNumber(fn)
	if !ok {
		return 0, false
	}
	switch strings.ToLower(fn.Name.Name) {
	case "todatetime", "fromunixtimestamp":
		return int64(n), true
	case "fromunixtimestamp64milli":
		return int64(n / 1000), true
	case "fromunixtimestamp64micro":
		return int64(n / 1_000_000), true
	}
	return 0, false
}

// ---- run_status eligibility ----

func statusFacts(where *parser.WhereClause, deployedFilter string) (hasDeployedEq, statusOther bool) {
	if where == nil || deployedFilter == "" {
		return false, false
	}
	for _, c := range flattenAnd(where.Expr) {
		if bo, ok := c.(*parser.BinaryOperation); ok {
			if val, op, ok := statusEq(bo); ok {
				if op == "=" && val == deployedFilter {
					hasDeployedEq = true
				} else {
					statusOther = true
				}
				continue
			}
		}
		if containsIdent(c, "run_status") {
			statusOther = true
		}
	}
	return hasDeployedEq, statusOther
}

// statusEq matches a simple `run_status <op> '<val>'` comparison.
func statusEq(bo *parser.BinaryOperation) (val, op string, ok bool) {
	lid, lIsID := unwrap(bo.LeftExpr).(*parser.Ident)
	rid, rIsID := unwrap(bo.RightExpr).(*parser.Ident)
	ls, lIsStr := unwrap(bo.LeftExpr).(*parser.StringLiteral)
	rs, rIsStr := unwrap(bo.RightExpr).(*parser.StringLiteral)
	if lIsID && lid.Name == "run_status" && rIsStr {
		return rs.Literal, string(bo.Operation), true
	}
	if rIsID && rid.Name == "run_status" && lIsStr {
		return ls.Literal, string(bo.Operation), true
	}
	return "", "", false
}

func addStatusFilter(sq *parser.SelectQuery, deployedFilter string) {
	pred := &parser.BinaryOperation{
		LeftExpr:  ident("run_status"),
		Operation: parser.TokenKindSingleEQ,
		RightExpr: &parser.StringLiteral{Literal: deployedFilter},
	}
	if sq.Where == nil {
		sq.Where = &parser.WhereClause{Expr: pred}
		return
	}
	sq.Where.Expr = buildAnd(append(flattenAnd(sq.Where.Expr), pred))
}

func dropStatusFilter(sq *parser.SelectQuery, deployedFilter string) {
	if sq.Where == nil {
		return
	}
	var kept []parser.Expr
	for _, c := range flattenAnd(sq.Where.Expr) {
		if bo, ok := c.(*parser.BinaryOperation); ok {
			if val, op, ok := statusEq(bo); ok && op == "=" && val == deployedFilter {
				continue
			}
		}
		kept = append(kept, c)
	}
	if len(kept) == 0 {
		sq.Where = nil
		return
	}
	sq.Where.Expr = buildAnd(kept)
}

// ---- aggregate classification + rendering ----

var rawAggFuncs = map[string]bool{
	"avg": true, "min": true, "max": true, "median": true, "count": true,
}
var mergeAggFuncs = map[string]string{
	"avgmerge": "avg", "minmerge": "min", "maxmerge": "max",
	"medianmerge": "median", "countmerge": "count",
}

// classifyAgg maps a projected function to a logical (metric, op) pair, in either
// raw or merge form. index is the array subscript behind it, 0 for none.
func classifyAgg(fn *parser.FunctionExpr, index int, fam *config.Family, idx *familyIndex) (aggTerm, bool) {
	name := strings.ToLower(fn.Name.Name)
	cols := paramIdentNames(fn)

	if rawAggFuncs[name] {
		if name == "count" {
			if idx.countMetric != "" {
				return aggTerm{metric: idx.countMetric, op: "count"}, true
			}
			if idx.rawOnly {
				// Raw-only family: bare count() is left verbatim (no MV state
				// column to merge), it just needs to classify as eligible.
				return aggTerm{op: "count"}, true
			}
			return aggTerm{}, false
		}
		if len(cols) == 1 {
			if metric, ok := idx.rawColMetric[cols[0]]; ok {
				return aggTerm{metric: metric, op: name}, true
			}
		}
		return aggTerm{}, false
	}
	if name == "quantilesmerge" || name == "quantilesbfloat16merge" {
		// The subscript says which level is meant. Without one the panel wants the
		// whole array, which no other table gives in the same form.
		levels := quantileLevels(fn)
		if index < 1 || index > len(levels) || fam.QuantileIndex(levels[index-1]) < 1 || len(cols) != 1 {
			return aggTerm{}, false
		}
		t, ok := idx.aggColInfo[cols[0]]
		if !ok || t.op != "median" {
			return aggTerm{}, false
		}
		if level := levels[index-1]; level != 0.5 {
			return aggTerm{metric: t.metric, op: "quantile", level: level}, true
		}
		return t, true
	}
	if op, ok := mergeAggFuncs[name]; ok {
		if op == "count" {
			if len(cols) == 1 {
				if t, ok := idx.aggColInfo[cols[0]]; ok {
					return t, true
				}
			}
			return aggTerm{}, false
		}
		if len(cols) >= 1 {
			if t, ok := idx.aggColInfo[cols[len(cols)-1]]; ok {
				return aggTerm{metric: t.metric, op: op}, true
			}
		}
	}
	return aggTerm{}, false
}

// renderAgg builds the expression for a logical term in the target form.
func renderAgg(t aggTerm, fam *config.Family, agg bool) parser.Expr {
	m := fam.Metrics[t.metric]
	if agg {
		switch t.op {
		case "count":
			return newAgg("countMerge", m.Count)
		case "avg":
			return newAgg("avgMerge", m.Avg)
		case "min":
			return newAgg("minMerge", m.Min)
		case "max":
			return newAgg("maxMerge", m.Max)
		case "median":
			return newQuantileMerge(fam, m.Quantile, 0.5)
		case "quantile":
			return newQuantileMerge(fam, m.Quantile, t.level)
		}
	}
	switch t.op {
	case "count":
		return newAgg("count")
	case "avg":
		return newAgg("avg", m.Raw)
	case "min":
		return newAgg("min", m.Raw)
	case "max":
		return newAgg("max", m.Raw)
	case "median":
		return newAgg("median", m.Raw)
	case "quantile":
		return parametricAgg("quantile", []string{levelString(t.level)}, m.Raw)
	}
	return newAgg("count")
}

// ---- generic helpers (reflection walk, flatten/build AND, unwrap) ----

// unwrap removes a ColumnExpr or a single-item parenthesized group to reach the
// inner expression. A bare `( expr )` parses to a *ParamExprList with one item;
// peeling it lets Grafana's per-conjunct parentheses flatten like plain ANDs.
func unwrap(e parser.Expr) parser.Expr {
	for {
		switch v := e.(type) {
		case *parser.ColumnExpr:
			e = v.Expr
		case *parser.ParamExprList:
			if v.ColumnArgList == nil && v.Items != nil && len(v.Items.Items) == 1 {
				e = v.Items.Items[0]
				continue
			}
			return e
		default:
			return e
		}
	}
}

func paramItems(fn *parser.FunctionExpr) []parser.Expr {
	if fn.Params == nil || fn.Params.Items == nil {
		return nil
	}
	return fn.Params.Items.Items
}

// aggFuncOf reaches the aggregate call inside a projected expression, looking
// through an array subscript, which it returns as index (0 for none, -1 for one
// that isn't a plain number).
//
// This matters because the rewriter emits `quantilesMerge(…)(col)[1]` for a
// median on a rollup, and that parses as an ObjectParams wrapping the call —
// so without this the rewriter cannot recognize its own output, and a panel
// hand-written in that form would never be re-tiered.
func aggFuncOf(e parser.Expr) (fn *parser.FunctionExpr, index int, ok bool) {
	switch v := unwrap(e).(type) {
	case *parser.FunctionExpr:
		return v, 0, true
	case *parser.ObjectParams:
		if fn, ok := unwrap(v.Object).(*parser.FunctionExpr); ok {
			return fn, subscript(v.Params), true
		}
	}
	return nil, 0, false
}

func subscript(list *parser.ArrayParamList) int {
	if list == nil || list.Items == nil || len(list.Items.Items) != 1 {
		return -1
	}
	if n, ok := unwrap(list.Items.Items[0]).(*parser.NumberLiteral); ok {
		if i, err := strconv.Atoi(n.Literal); err == nil {
			return i
		}
	}
	return -1
}

// quantileLevels are the numbers in the first brackets of `quantilesMerge(…)(col)`.
func quantileLevels(fn *parser.FunctionExpr) []float64 {
	var levels []float64
	for _, item := range paramItems(fn) {
		n, ok := unwrap(item).(*parser.NumberLiteral)
		if !ok {
			return nil
		}
		level, err := strconv.ParseFloat(n.Literal, 64)
		if err != nil {
			return nil
		}
		levels = append(levels, level)
	}
	return levels
}

// paramIdentNames returns the names of all column identifiers appearing anywhere
// in a function's argument groups (covers both ()() arg-group forms).
func paramIdentNames(fn *parser.FunctionExpr) []string {
	var names []string
	if fn.Params != nil {
		walk(reflect.ValueOf(fn.Params), func(n any) {
			if id, ok := n.(*parser.Ident); ok {
				names = append(names, id.Name)
			}
		})
	}
	return names
}

func firstNumber(fn *parser.FunctionExpr) (float64, bool) {
	var out float64
	found := false
	walk(reflect.ValueOf(fn.Params), func(n any) {
		if found {
			return
		}
		if nl, ok := n.(*parser.NumberLiteral); ok {
			if v, err := strconv.ParseFloat(nl.Literal, 64); err == nil {
				out, found = v, true
			}
		}
	})
	return out, found
}

func constInt(e parser.Expr) (int, bool) {
	if nl, ok := unwrap(e).(*parser.NumberLiteral); ok {
		if v, err := strconv.Atoi(nl.Literal); err == nil {
			return v, true
		}
	}
	return 0, false
}

func renameIdent(root any, from, to string) {
	walk(reflect.ValueOf(root), func(n any) {
		if id, ok := n.(*parser.Ident); ok && id.Name == from {
			id.Name = to
		}
	})
}

func containsIdent(root any, name string) bool {
	found := false
	walk(reflect.ValueOf(root), func(n any) {
		if id, ok := n.(*parser.Ident); ok && id.Name == name {
			found = true
		}
	})
	return found
}

func flattenAnd(e parser.Expr) []parser.Expr {
	e = unwrap(e)
	if b, ok := e.(*parser.BinaryOperation); ok && b.Operation == parser.TokenKind(parser.KeywordAnd) {
		return append(flattenAnd(b.LeftExpr), flattenAnd(b.RightExpr)...)
	}
	return []parser.Expr{e}
}

func buildAnd(cs []parser.Expr) parser.Expr {
	if len(cs) == 0 {
		return nil
	}
	res := cs[0]
	for _, c := range cs[1:] {
		res = &parser.BinaryOperation{LeftExpr: res, Operation: parser.TokenKind(parser.KeywordAnd), RightExpr: c}
	}
	return res
}

// walk visits every non-nil pointer node in an AST subtree exactly once.
func walk(v reflect.Value, visit func(any)) {
	switch v.Kind() {
	case reflect.Pointer:
		if v.IsNil() {
			return
		}
		visit(v.Interface())
		walk(v.Elem(), visit)
	case reflect.Interface:
		if v.IsNil() {
			return
		}
		walk(v.Elem(), visit)
	case reflect.Struct:
		for i := 0; i < v.NumField(); i++ {
			if f := v.Field(i); f.CanInterface() {
				walk(f, visit)
			}
		}
	case reflect.Slice, reflect.Array:
		for i := 0; i < v.Len(); i++ {
			walk(v.Index(i), visit)
		}
	}
}
