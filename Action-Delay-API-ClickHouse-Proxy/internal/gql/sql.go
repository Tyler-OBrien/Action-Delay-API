package gql

import (
	"fmt"
	"maps"
	"slices"
	"sort"
	"strconv"
	"strings"

	"adp-proxy/internal/config"
	"adp-proxy/internal/rewrite"
)

// query is a generated statement plus the decisions that produced it, so the
// resolver can report the tier back to the caller.
type query struct {
	sql         string
	table       string
	tier        string
	intervalMin int
}

// buildFamilySQL renders the statement for one family field. Every identifier
// comes from config or from a field name already validated against the plan —
// argument *values* are the only caller-controlled input, and they are quoted.
func buildFamilySQL(
	plan *familyPlan,
	fields []string,
	filters map[string][]string,
	fromSec, toSec int64,
	table, timeCol string,
	intervalMin int,
	agg bool,
) (*query, error) {
	q := &query{table: table, intervalMin: intervalMin}

	// Split the requested fields into dimensions and aggregates, preserving a
	// deterministic order regardless of how the client ordered its selection.
	var dims, metrics []string
	for _, f := range fields {
		switch {
		case f == "time":
		case f == rowCountField && plan.hasRowCount:
			metrics = append(metrics, f)
		case plan.dimField[f] != "":
			dims = append(dims, f)
		default:
			if _, ok := plan.metricField[f]; ok {
				metrics = append(metrics, f)
			}
		}
	}
	sort.Strings(dims)
	sort.Strings(metrics)

	sel := []string{fmt.Sprintf("toStartOfInterval(%s, INTERVAL %d MINUTE) AS t", timeCol, intervalMin)}
	group := []string{"t"}
	for _, d := range dims {
		col := plan.dimField[d]
		sel = append(sel, fmt.Sprintf("%s AS %s", col, quoteIdent(d)))
		group = append(group, col)
	}
	for _, f := range metrics {
		if f == rowCountField {
			sel = append(sel, fmt.Sprintf("count() AS %s", quoteIdent(f)))
			continue
		}
		expr, err := aggExpr(plan.fam, plan.metricField[f], agg)
		if err != nil {
			return nil, err
		}
		sel = append(sel, fmt.Sprintf("%s AS %s", expr, quoteIdent(f)))
	}

	where := []string{
		fmt.Sprintf("%s >= toDateTime(%d)", timeCol, fromSec),
		fmt.Sprintf("%s <= toDateTime(%d)", timeCol, toSec),
	}
	// The MVs are built with the status filter baked in, so it belongs only on
	// the raw tier — adding it to an aggregated tier would reference a column
	// the rollup does not carry.
	if !agg && plan.fam.Raw.Filter != "" {
		where = append(where, plan.fam.Raw.Filter)
	}
	if !agg && plan.fam.Raw.DeployedFilter != "" {
		where = append(where, fmt.Sprintf("run_status = %s", quoteString(plan.fam.Raw.DeployedFilter)))
	}
	for _, f := range sortedKeys(filters) {
		vals := filters[f]
		col, ok := plan.dimField[f]
		if !ok {
			continue
		}
		if len(vals) == 0 {
			// An explicitly empty list means "match nothing". Widening to
			// everything here would turn a cleared filter into the broadest
			// possible query — the opposite of what the caller asked for.
			// ClickHouse rejects `IN ()`, so express it as a false predicate.
			where = append(where, "1 = 0")
			continue
		}
		quoted := make([]string, len(vals))
		for i, v := range vals {
			quoted[i] = quoteString(v)
		}
		where = append(where, fmt.Sprintf("%s IN (%s)", col, strings.Join(quoted, ", ")))
	}

	q.sql = fmt.Sprintf("SELECT %s FROM %s WHERE %s GROUP BY %s ORDER BY t",
		strings.Join(sel, ", "),
		quoteIdent(table),
		strings.Join(where, " AND "),
		strings.Join(group, ", "),
	)
	return q, nil
}

// aggExpr renders one aggregate in either raw or merge form.
//
// The median case is deliberately not medianMerge: these MV columns hold
// quantilesState(0.5, 0.9, 0.99) states, and medianMerge expects an
// AggregateFunction(quantile, …) state, so it is a type error against this
// schema. quantilesMerge with the matching levels, indexed to the first, is the
// form that actually reads a p50 out of them.
func aggExpr(fam *config.Family, ref aggRef, agg bool) (string, error) {
	m, ok := fam.Metrics[ref.metric]
	if !ok {
		return "", fmt.Errorf("family %q has no metric %q", fam.Name, ref.metric)
	}
	if !agg {
		if ref.op == "count" {
			return "count()", nil
		}
		if m.Raw == "" {
			return "", fmt.Errorf("family %q metric %q has no raw column", fam.Name, ref.metric)
		}
		if level, tail := tailLevels[ref.op]; tail {
			return fmt.Sprintf("quantile(%s)(%s)", strconv.FormatFloat(level, 'g', -1, 64), m.Raw), nil
		}
		return fmt.Sprintf("%s(%s)", ref.op, m.Raw), nil
	}
	switch ref.op {
	case "avg":
		return fmt.Sprintf("avgMerge(%s)", m.Avg), nil
	case "min":
		return fmt.Sprintf("minMerge(%s)", m.Min), nil
	case "max":
		return fmt.Sprintf("maxMerge(%s)", m.Max), nil
	case "count":
		return fmt.Sprintf("countMerge(%s)", m.Count), nil
	case "median":
		return rewrite.QuantileMergeSQL(fam, m.Quantile), nil
	case "p90", "p99":
		return rewrite.QuantileLevelMergeSQL(fam, m.Quantile, tailLevels[ref.op]), nil
	}
	return "", fmt.Errorf("unknown aggregate %q", ref.op)
}

// buildGenericSQL renders the bounded statement for an unmodeled table. Only
// allowlisted columns are projected, and the row limit is always present. The
// time column keeps its own name rather than being aliased, so the keys in each
// row match the `columns` list the caller is handed.
func buildGenericSQL(g *genericPlan, fromSec, toSec int64, limit int) string {
	cols := make([]string, 0, len(g.columns)+1)
	for _, c := range genericColumns(g) {
		cols = append(cols, quoteIdent(c))
	}
	return fmt.Sprintf(
		"SELECT %s FROM %s WHERE %s >= toDateTime(%d) AND %s <= toDateTime(%d) ORDER BY %s DESC LIMIT %d",
		strings.Join(cols, ", "), quoteIdent(g.table),
		quoteIdent(g.timeCol), fromSec, quoteIdent(g.timeCol), toSec,
		quoteIdent(g.timeCol), limit,
	)
}

// genericColumns is the projected column list: the allowlist plus the time
// column, which is always returned and need not be listed in config.
func genericColumns(g *genericPlan) []string {
	for _, c := range g.columns {
		if c == g.timeCol {
			return g.columns
		}
	}
	return append(append([]string{}, g.columns...), g.timeCol)
}

// quoteIdent backtick-quotes an identifier. Identifiers here originate in
// config or in generated field names, never in caller input, so this is
// defence in depth rather than the primary control.
func quoteIdent(s string) string {
	return "`" + strings.ReplaceAll(s, "`", "``") + "`"
}

// quoteString renders a caller-supplied filter value as a ClickHouse string
// literal. This IS the primary control for the one place caller input reaches
// the SQL text.
func quoteString(s string) string {
	return "'" + strings.NewReplacer(`\`, `\\`, `'`, `\'`).Replace(s) + "'"
}

func sortedKeys(m map[string][]string) []string {
	return slices.Sorted(maps.Keys(m))
}
