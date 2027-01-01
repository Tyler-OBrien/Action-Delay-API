package rewrite

import (
	"strings"
	"testing"

	"github.com/AfterShip/clickhouse-sql-parser/parser"
)

// The plural-interval fold is marked safe to forward, so unlike parameter
// substitution its output really does reach ClickHouse. A blanket text
// replacement would silently edit predicates.
func TestPluralFoldSkipsStringLiterals(t *testing.T) {
	r := New(testCfg(t))

	const q = `SELECT toStartOfInterval(run_time, INTERVAL 1 MINUTES) AS t, avg(run_length) AS d ` +
		`FROM "default"."job_runs" WHERE run_status = 'Deployed' AND run_info = 'INTERVAL 5 MINUTES' ` +
		`AND run_time >= toDateTime(1749000000) AND run_time <= toDateTime(1751592000) GROUP BY t ORDER BY t`

	res := r.Rewrite(q)
	if !res.Changed {
		t.Fatalf("expected a rewrite; reason=%q", res.Reason)
	}
	// The literal must survive verbatim: shortening it would change which rows
	// the predicate matches, silently.
	if !strings.Contains(res.SQL, `'INTERVAL 5 MINUTES'`) {
		t.Errorf("string literal was modified:\n%s", res.SQL)
	}
	// The real interval must still have been normalized and re-bucketed.
	if strings.Contains(res.SQL, "INTERVAL 1 MINUTES") {
		t.Errorf("the actual interval was not normalized:\n%s", res.SQL)
	}

	t.Run("unit inside a literal is left alone", func(t *testing.T) {
		got := foldPluralIntervals(`x = 'INTERVAL 5 MINUTES' AND y > INTERVAL 2 HOURS`)
		const want = `x = 'INTERVAL 5 MINUTES' AND y > INTERVAL 2 HOUR`
		if got != want {
			t.Errorf("got  %q\nwant %q", got, want)
		}
	})

	t.Run("escaped quotes do not confuse the scan", func(t *testing.T) {
		got := foldPluralIntervals(`x = 'it\'s INTERVAL 5 MINUTES' AND y > INTERVAL 2 DAYS`)
		if !strings.Contains(got, `INTERVAL 5 MINUTES'`) {
			t.Errorf("literal was modified: %s", got)
		}
		if !strings.Contains(got, "INTERVAL 2 DAY ") && !strings.HasSuffix(got, "INTERVAL 2 DAY") {
			t.Errorf("real interval was not normalized: %s", got)
		}
	})
}

// A dimension the rollups group by but omit from their sorting key cannot be
// answered from an MV — AggregatingMergeTree collapses its distinct values. The
// rewriter must fall back to raw, exactly as the GraphQL resolver does.
func TestRawOnlyDimensionForcesRawTier(t *testing.T) {
	r := New(withErrorTables(testCfg(t)))
	const bounds = `run_time >= toDateTime(1743465600) AND run_time <= toDateTime(1751241600)`

	grouped := r.Rewrite(`SELECT toStartOfInterval(run_time, INTERVAL 1 HOUR) AS t, error_hash, count() AS c ` +
		`FROM "default"."api_errors" WHERE ` + bounds + ` GROUP BY t, error_hash ORDER BY t`)
	if grouped.Tier != "raw" {
		t.Errorf("tier: got %q want raw (reason=%q)", grouped.Tier, grouped.Reason)
	}
	if strings.Contains(grouped.SQL, "_mv_") {
		t.Errorf("query was retargeted onto a rollup:\n%s", grouped.SQL)
	}
	if strings.Contains(grouped.SQL, "countMerge") {
		t.Errorf("raw tier used a merge combinator:\n%s", grouped.SQL)
	}

	// Without that dimension the same query must still roll up, or the fallback
	// would have cost every api_errors panel its acceleration.
	plain := r.Rewrite(`SELECT toStartOfInterval(run_time, INTERVAL 1 HOUR) AS t, count() AS c ` +
		`FROM "default"."api_errors" WHERE ` + bounds + ` GROUP BY t ORDER BY t`)
	if plain.Tier == "raw" {
		t.Errorf("tier: got raw, expected a rollup (reason=%q)", plain.Reason)
	}
	if !strings.Contains(plain.SQL, "countMerge") {
		t.Errorf("rollup did not merge the count state:\n%s", plain.SQL)
	}
}

// The rewriter emits quantilesMerge(…)(col)[1] for a median on a rollup, which
// parses as an ObjectParams rather than a FunctionExpr. If it cannot classify
// that shape it cannot re-tier its own output, and a panel written in that form
// is stuck on whichever tier it was authored against.
func TestRewriterClassifiesItsOwnMedianOutput(t *testing.T) {
	r := New(testCfg(t))

	wide := r.Rewrite(`SELECT job_name, toStartOfInterval(run_time, INTERVAL 1 MINUTE) AS t, median(run_length) AS m ` +
		`FROM job_runs WHERE run_time >= toDateTime(1743465600) AND run_time <= toDateTime(1751241600) ` +
		`AND run_status = 'Deployed' GROUP BY job_name, t`)
	if !wide.Changed || !strings.Contains(wide.SQL, "quantilesBFloat16Merge(0.5, 0.9, 0.99)") {
		t.Fatalf("expected a merge form on the rollup, got: %s", wide.SQL)
	}

	// Feed that output back in over a short range; it must come back to raw.
	narrow := strings.NewReplacer(
		"toDateTime(1743465600)", "toDateTime(1751328000)",
		"toDateTime(1751241600)", "toDateTime(1751338800)",
	).Replace(wide.SQL)

	back := r.Rewrite(narrow)
	if back.Tier != "raw" {
		t.Errorf("tier: got %q want raw (reason=%q)", back.Tier, back.Reason)
	}
	if !strings.Contains(back.SQL, "median(run_length)") {
		t.Errorf("median was not rendered in raw form:\n%s", back.SQL)
	}
}

// Every other failure path forwards with the row cap applied; a panic is the
// least understood failure of all, so it must not be the one that forwards
// uncapped.
func TestPanicRecoveryKeepsGuard(t *testing.T) {
	r := New(testCfg(t))
	for _, in := range []string{
		"",
		"not sql at all ;;;",
		"SELECT",
		strings.Repeat("SELECT (", 200),
		"SELECT avg(run_length) FROM job_runs WHERE run_time >= toDateTime() GROUP BY t",
	} {
		res := r.Rewrite(in)
		if res.Reason == "panic during rewrite" && !res.Guard {
			t.Errorf("panic path forwarded without the row guard for %q", in)
		}
	}
}

// The merge levels must come from config, not from two hardcoded copies: an MV
// built with different levels would otherwise return the wrong percentile under
// the name "median".
func TestQuantileLevelsComeFromConfig(t *testing.T) {
	cfg := testCfg(t)
	fam := &cfg.Families[0]
	if got := QuantileMergeSQL(fam, "quan_run_length", 0.5); got != "quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_run_length)[1]" {
		t.Errorf("default levels: got %s", got)
	}

	// A view built with 0.5 in a different position must be indexed there.
	fam.QuantileLevels = []float64{0.9, 0.5, 0.99}
	if got := QuantileMergeSQL(fam, "q", 0.5); got != "quantilesBFloat16Merge(0.9, 0.5, 0.99)(q)[2]" {
		t.Errorf("reordered levels: got %s", got)
	}

	// And the AST path must agree with the string path byte for byte, or the
	// rewriter and the GraphQL builder would disagree about the same column.
	fam.QuantileLevels = []float64{0.5, 0.95}
	if got, want := parser.Format(newQuantileMerge(fam, "q", 0.95)), QuantileMergeSQL(fam, "q", 0.95); got != want {
		t.Errorf("AST and SQL renderers disagree:\n ast: %s\n sql: %s", got, want)
	}

	// The two kinds of states can't be read as each other. Without a kind it is the old one.
	for i := range cfg.Families {
		if cfg.Families[i].Name == "apiErrors" {
			if got := QuantileMergeSQL(&cfg.Families[i], "q", 0.99); got != "quantilesMerge(0.5, 0.9, 0.99)(q)[3]" {
				t.Errorf("error tables: got %s", got)
			}
		}
	}
}

// "99 of 100" was taken for a median: on a short range the panel then showed the
// median under the other's name.
func TestRewriterKeepsTheLevelOfAQuantile(t *testing.T) {
	r := New(withErrorTables(testCfg(t)))
	ask := func(expr, table, from string) Result {
		return r.Rewrite("SELECT job_name, toStartOfInterval(average_time, INTERVAL 1 HOUR) AS t, " + expr + " AS slow FROM " + table +
			" WHERE average_time >= toDateTime(" + from + ") AND average_time <= toDateTime(1751338800) GROUP BY job_name, t")
	}
	const short, long = "1751328000", "1743465600"
	for _, c := range []struct{ expr, table, from, want string }{
		{"quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_run_length)[3]", "job_runs_30m", short, "quantile(0.99)(run_length) AS slow FROM job_runs WHERE"},
		{"quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_run_length)[2]", "job_runs_12h", short, "quantile(0.9)(run_length) AS slow FROM job_runs WHERE"},
		{"quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_run_length)[1]", "job_runs_30m", short, "median(run_length) AS slow FROM job_runs WHERE"},
		{"quantilesMerge(0.5, 0.9, 0.99)(quan_response_latency)[3]", "api_errors_mv_30_mins", short, "quantile(0.99)(response_latency) AS slow FROM api_errors WHERE"},
		{"quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_run_length)[3]", "job_runs_12h", long, "quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_run_length)[3] AS slow FROM job_runs_30m WHERE"},
	} {
		if got := ask(c.expr, c.table, c.from); !strings.Contains(got.SQL, c.want) {
			t.Errorf("%s from %s:\n got  %s (%s)\n want %s", c.expr, c.table, got.SQL, got.Reason, c.want)
		}
	}
	// The whole list of levels, a position that isn't there, and a level the states don't have stay as they are.
	for _, expr := range []string{
		"quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_run_length)", "quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_run_length)[4]",
		"quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_run_length)[-1]", "quantilesBFloat16Merge(0.5, 0.95)(quan_run_length)[2]",
	} {
		if got := ask(expr, "job_runs_30m", short); got.Changed {
			t.Errorf("%s was changed to %s", expr, got.SQL)
		}
	}
}
