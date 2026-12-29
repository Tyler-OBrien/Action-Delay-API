// Package gql serves a read-only GraphQL API over the ClickHouse tables the
// proxy already models. The schema is not hand-written: it is generated at
// startup from config.Families, so a family added to config.yaml becomes a
// queryable field with no code change, and the two descriptions of the data can
// never drift apart.
//
// Resolvers emit SQL that is already targeted at the right materialized-view
// tier and bucket interval, using the same ladder the rewriter uses. Sampling is
// therefore structural here rather than best-effort: there is no SQL text to
// recognize, because this package wrote it.
//
// Note what that does and does not bound. The number of time buckets is capped
// at maxPoints, but selecting dimensions multiplies rows by their cardinality,
// so a query can still ask for more than the upstream row cap allows. Such a
// query is refused by ClickHouse rather than truncated — a partial time series
// would render as a chart with silently missing data.
package gql

import (
	"fmt"
	"sort"
	"strconv"
	"strings"
	"time"

	"adp-proxy/internal/config"

	"github.com/graphql-go/graphql"
	"github.com/graphql-go/graphql/language/ast"
)

// ops are the aggregate operations a metric can expose, in the order their
// fields are declared. Each maps to a config.Metric column that may be empty —
// only the ops a family actually configures become fields.
var ops = []struct {
	name string // GraphQL field prefix
	col  func(config.Metric) string
}{
	{"avg", func(m config.Metric) string { return m.Avg }},
	{"min", func(m config.Metric) string { return m.Min }},
	{"max", func(m config.Metric) string { return m.Max }},
	{"median", func(m config.Metric) string { return m.Quantile }},
	{"p90", func(m config.Metric) string { return m.Quantile }},
	{"p99", func(m config.Metric) string { return m.Quantile }},
	{"count", func(m config.Metric) string { return m.Count }},
}

// tailLevels are the quantile ops beyond the median. On a rollup they read
// another index of the same quantilesState, so a family only exposes one when
// its states were built with that level.
var tailLevels = map[string]float64{"p90": 0.9, "p99": 0.99}

// Schema is the generated schema plus the lookup tables the resolvers need to
// turn a GraphQL field name back into a column.
type Schema struct {
	graphql.Schema
	generic map[string]*genericPlan // table name -> plan
	cfg     *config.Config
}

// familyPlan is everything a resolver needs for one family, precomputed.
type familyPlan struct {
	fam *config.Family
	// dimField maps a GraphQL point field to its ClickHouse column, e.g.
	// "jobName" -> "job_name". Also the set of valid filter arguments.
	dimField map[string]string
	// metricField maps a GraphQL point field to the aggregate it selects, e.g.
	// "avgRunLength" -> {metric: "run_length", op: "avg"}.
	metricField map[string]aggRef
	rawOnly     bool
	hasRowCount bool // exposes the bare `count` field
	// rawOnlyField holds the GraphQL field names whose dimension the rollup
	// tiers cannot answer correctly; selecting or filtering on one forces the
	// query back onto the raw table.
	rawOnlyField map[string]bool
}

// rowCountField is the point field holding a bucket's raw row count. It is
// distinct from a per-metric count, which merges a configured count state.
const rowCountField = "count"

type aggRef struct {
	metric string
	op     string
}

// genericPlan mirrors familyPlan for an unmodeled table.
type genericPlan struct {
	table    string
	timeCol  string
	maxLimit int
	columns  []string
}

// Build generates the schema from config. It fails rather than silently
// omitting a field, so a malformed family surfaces at startup and not on the
// first query that touches it.
func Build(cfg *config.Config, res *Resolver) (*Schema, error) {
	s := &Schema{
		generic: map[string]*genericPlan{},
		cfg:     cfg,
	}
	fields := graphql.Fields{}

	// Families are iterated in config order so the generated SDL is stable.
	for i := range cfg.Families {
		fam := &cfg.Families[i]
		name := lowerFirst(fam.Name)
		if _, dup := fields[name]; dup {
			return nil, fmt.Errorf("gql: duplicate family field %q", name)
		}
		plan, field, err := s.buildFamily(fam, res)
		if err != nil {
			return nil, err
		}
		fields[name] = field
		if name == "websocketMonitoring" {
			if plan.dimField["source"] == "" || plan.dimField["closecode"] == "" || fam.Metrics["duration"].Raw == "" {
				return nil, fmt.Errorf("websocket summary requires source, closecode and raw duration")
			}
			const summaryName = "websocketMonitoringSummary"
			if _, exists := fields[summaryName]; exists {
				return nil, fmt.Errorf("duplicate field %s", summaryName)
			}
			fields[summaryName] = websocketSummaryField(plan, res)
		}
	}

	if len(cfg.GraphQL.GenericTables) > 0 {
		for i := range cfg.GraphQL.GenericTables {
			g := &cfg.GraphQL.GenericTables[i]
			s.generic[g.Table] = &genericPlan{
				table: g.Table, timeCol: g.TimeCol,
				maxLimit: g.MaxLimit, columns: g.Columns,
			}
		}
		if _, clash := fields["table"]; clash {
			return nil, fmt.Errorf("gql: a family generates the field %q, which the generic table query needs", "table")
		}
		fields["table"] = s.genericField(res)
	}

	schema, err := graphql.NewSchema(graphql.SchemaConfig{
		Query: graphql.NewObject(graphql.ObjectConfig{
			Name: "Query",
			Description: "Time-series analytics over ClickHouse. Each field is bucketed to at " +
				"most maxPoints time buckets; selecting dimensions multiplies the row count by " +
				"their cardinality, and a result too large to return is refused rather than truncated.",
			Fields: fields,
		}),
	})
	if err != nil {
		return nil, fmt.Errorf("gql: build schema: %w", err)
	}
	s.Schema = schema
	return s, nil
}

func (s *Schema) buildFamily(fam *config.Family, res *Resolver) (*familyPlan, *graphql.Field, error) {
	plan := &familyPlan{
		fam:          fam,
		dimField:     map[string]string{},
		metricField:  map[string]aggRef{},
		rawOnlyField: map[string]bool{},
		rawOnly:      len(fam.Tiers) == 0,
	}
	typeName := upperFirst(fam.Name)

	pointFields := graphql.Fields{
		"time": &graphql.Field{
			Type:        graphql.NewNonNull(timeScalar),
			Description: "Start of the bucket.",
		},
	}

	// Reserved point fields and query arguments. A dimension or metric that
	// generates one of these names would not merely shadow it — the schema and
	// the SQL builder resolve collisions in opposite orders, so the field would
	// be typed as one thing and queried as another. Rejecting at startup keeps
	// that from becoming a silently wrong column at query time.
	reservedPoint := map[string]string{
		"time":        "the bucket timestamp",
		rowCountField: "the bucket row count",
		"t":           "the bucket SQL alias",
	}
	reservedArg := map[string]string{
		"from": "the range start", "to": "the range end", "maxPoints": "the bucket target", "daily": "daily WebSocket buckets",
	}

	for _, dim := range fam.Dimensions {
		f := lowerFirst(snakeToCamel(dim))
		if what, clash := reservedPoint[f]; clash {
			return nil, nil, fmt.Errorf("gql: family %q: dimension %q generates field %q, which is reserved for %s",
				fam.Name, dim, f, what)
		}
		if what, clash := reservedArg[f]; clash {
			return nil, nil, fmt.Errorf("gql: family %q: dimension %q generates argument %q, which is reserved for %s",
				fam.Name, dim, f, what)
		}
		if prev, dup := plan.dimField[f]; dup {
			return nil, nil, fmt.Errorf("gql: family %q: dimensions %q and %q both generate field %q",
				fam.Name, prev, dim, f)
		}
		plan.dimField[f] = dim
		desc := fmt.Sprintf(
			"Dimension `%s`. Selecting it groups by it, multiplying the returned rows by its cardinality.", dim)
		if fam.IsRawOnlyDimension(dim) {
			plan.rawOnlyField[f] = true
			desc += " The rollup tiers cannot group by this correctly, so using it" +
				" forces the query onto the raw table — check the returned `tier`."
		}
		pointFields[f] = &graphql.Field{Type: graphql.String, Description: desc}
	}

	// Metric map order is not stable in Go, so sort for a deterministic schema.
	metricNames := make([]string, 0, len(fam.Metrics))
	for name := range fam.Metrics {
		metricNames = append(metricNames, name)
	}
	sort.Strings(metricNames)

	for _, mn := range metricNames {
		m := fam.Metrics[mn]
		for _, op := range ops {
			// A family exposes an op only where it has something to compute
			// from: a raw column on the raw tier, a state column to merge on a
			// rollup. A per-metric count needs a real count state column —
			// without one, a bucket's row count is a property of the bucket
			// rather than of any single metric, and is exposed once as `count`.
			if op.name == "count" {
				if m.Count == "" {
					continue
				}
			} else if plan.rawOnly {
				if m.Raw == "" {
					continue
				}
			} else if op.col(m) == "" {
				continue
			} else if level, tail := tailLevels[op.name]; tail && fam.QuantileIndex(level) < 0 {
				continue
			} else if m.Raw == "" {
				// The ladder stays on the raw tier for spans up to roughly 41
				// days, so a metric with rollup columns but no raw column would
				// fail on almost every realistic range and work only on very
				// wide ones. Refuse at startup rather than at query time.
				return nil, nil, fmt.Errorf(
					"gql: family %q: metric %q declares %s but no raw column, so it cannot be served from %q",
					fam.Name, mn, op.name, fam.Raw.Table)
			}
			f := op.name + upperFirst(snakeToCamel(mn))
			if _, dup := plan.metricField[f]; dup {
				return nil, nil, fmt.Errorf("gql: family %q: duplicate field %q", fam.Name, f)
			}
			if dim, clash := plan.dimField[f]; clash {
				// The schema would type this Float (metrics are written last)
				// while buildFamilySQL would treat it as a dimension, emitting a
				// GROUP BY on a string column for a Float field.
				return nil, nil, fmt.Errorf("gql: family %q: metric field %q collides with dimension %q",
					fam.Name, f, dim)
			}
			if _, clash := reservedPoint[f]; clash {
				return nil, nil, fmt.Errorf("gql: family %q: metric field %q is reserved", fam.Name, f)
			}
			plan.metricField[f] = aggRef{metric: mn, op: op.name}
			pointFields[f] = &graphql.Field{
				// Float, not Int: run_length and friends are UInt64 and
				// response_latency is UInt32, both of which overflow GraphQL's
				// signed 32-bit Int.
				Type:        graphql.Float,
				Description: fmt.Sprintf("`%s` of `%s`.", op.name, mn),
			}
		}
	}

	// A tier-less family always reads its raw rows, so a plain count() is both
	// meaningful and cheap. Tiered families have no equivalent: on a rollup the
	// row count is the count of buckets, not of underlying events, so it is only
	// offered where a count state column was configured.
	if plan.rawOnly {
		plan.hasRowCount = true
		pointFields[rowCountField] = &graphql.Field{
			Type:        graphql.Float,
			Description: "Number of rows in this bucket.",
		}
	}

	pointType := graphql.NewObject(graphql.ObjectConfig{
		Name:        typeName + "Point",
		Description: fmt.Sprintf("One bucket of `%s`.", fam.Raw.Table),
		Fields:      pointFields,
	})

	seriesType := graphql.NewObject(graphql.ObjectConfig{
		Name: typeName + "Series",
		Fields: graphql.Fields{
			"tier": &graphql.Field{
				Type:        graphql.NewNonNull(graphql.String),
				Description: "Which tier answered: `raw`, or a materialized-view tier such as `m30` / `h12`.",
			},
			"intervalMinutes": &graphql.Field{
				Type:        graphql.NewNonNull(graphql.Int),
				Description: "Bucket width actually used, chosen from the span and maxPoints.",
			},
			"table": &graphql.Field{
				Type:        graphql.NewNonNull(graphql.String),
				Description: "Physical ClickHouse table queried.",
			},
			"points": &graphql.Field{Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(pointType)))},
		},
	})

	args := graphql.FieldConfigArgument{
		"from": &graphql.ArgumentConfig{
			Type:        graphql.NewNonNull(timeScalar),
			Description: "Inclusive start of the range.",
		},
		"to": &graphql.ArgumentConfig{
			Type:        graphql.NewNonNull(timeScalar),
			Description: "Inclusive end of the range.",
		},
		"maxPoints": &graphql.ArgumentConfig{
			Type:         graphql.Int,
			DefaultValue: defaultMaxPoints(s.cfg),
			Description:  "Target bucket count. Clamped to the server ceiling.",
		},
	}
	if lowerFirst(fam.Name) == "websocketMonitoring" {
		args["daily"] = &graphql.ArgumentConfig{Type: graphql.Boolean, Description: "Use UTC daily buckets, bounded by the configured maximum points."}
	}
	for f, col := range plan.dimField {
		args[f] = &graphql.ArgumentConfig{
			Type:        graphql.NewList(graphql.NewNonNull(graphql.String)),
			Description: fmt.Sprintf("Restrict to these `%s` values.", col),
		}
	}

	field := &graphql.Field{
		Type:        graphql.NewNonNull(seriesType),
		Description: fmt.Sprintf("Time series over `%s`.", fam.Raw.Table),
		Args:        args,
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return res.resolveFamily(p, plan)
		},
	}
	return plan, field, nil
}

func (s *Schema) genericField(res *Resolver) *graphql.Field {
	rowType := graphql.NewObject(graphql.ObjectConfig{
		Name: "TableResult",
		Fields: graphql.Fields{
			"table":   &graphql.Field{Type: graphql.NewNonNull(graphql.String)},
			"columns": &graphql.Field{Type: graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(graphql.String)))},
			"rows": &graphql.Field{
				Type:        graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(jsonScalar))),
				Description: "Raw rows as JSON objects keyed by column name.",
			},
		},
	})

	names := make([]string, 0, len(s.generic))
	for n := range s.generic {
		names = append(names, n)
	}
	sort.Strings(names)

	return &graphql.Field{
		Type: graphql.NewNonNull(rowType),
		Description: "Bounded access to tables with no sampling model. Rows are returned as-is, " +
			"time bounds are mandatory, and the row count is hard-capped. Allowed tables: " +
			strings.Join(names, ", ") + ".",
		Args: graphql.FieldConfigArgument{
			"name": &graphql.ArgumentConfig{Type: graphql.NewNonNull(graphql.String)},
			"from": &graphql.ArgumentConfig{Type: graphql.NewNonNull(timeScalar)},
			"to":   &graphql.ArgumentConfig{Type: graphql.NewNonNull(timeScalar)},
			"limit": &graphql.ArgumentConfig{
				Type:         graphql.Int,
				DefaultValue: 1000,
				Description:  "Clamped to the table's configured maxLimit.",
			},
		},
		Resolve: func(p graphql.ResolveParams) (any, error) {
			return res.resolveGeneric(p, s.generic)
		},
	}
}

func defaultMaxPoints(cfg *config.Config) int {
	if cfg.MaxPoints > 0 && cfg.MaxPoints <= cfg.GraphQL.MaxPoints {
		return cfg.MaxPoints
	}
	return cfg.GraphQL.MaxPoints
}

// requestedFields returns the field names selected directly under the current
// resolver's `points` field. Driving SQL from this is what keeps the SELECT list
// to exactly what the caller asked for.
func requestedFields(p graphql.ResolveParams, under string) []string {
	seen := map[string]bool{}
	var out []string
	// graphql-go merges selections that resolve to the same response key into
	// several FieldASTs, so reading only the first would silently drop the
	// fields named by the rest.
	for _, fa := range p.Info.FieldASTs {
		if fa == nil {
			continue
		}
		eachField(fa.SelectionSet, p.Info.Fragments, map[string]bool{}, func(f *ast.Field) {
			if f.Name == nil || f.Name.Value != under {
				return
			}
			eachField(f.SelectionSet, p.Info.Fragments, map[string]bool{}, func(g *ast.Field) {
				if g.Name == nil || seen[g.Name.Value] {
					return
				}
				seen[g.Name.Value] = true
				out = append(out, g.Name.Value)
			})
		})
	}
	return out
}

// eachField calls fn for every concrete field in a selection set, resolving
// fragment spreads and inline fragments along the way.
//
// It carries no node budget of its own, unlike the walker in limits.go, because
// it only ever runs after checkDocument has bounded the document's depth — which
// caps fragment expansion at 2^maxDepth.
//
// Looking through fragments is not optional: Relay always emits them and Apollo
// emits them for any reused shape, so a walk that only recognises literal fields
// would generate SQL missing the columns those clients asked for — and, because
// graphql-go still resolves the fields, return them as null with no error.
func eachField(set *ast.SelectionSet, frags map[string]ast.Definition, active map[string]bool, fn func(*ast.Field)) {
	if set == nil {
		return
	}
	for _, sel := range set.Selections {
		switch s := sel.(type) {
		case *ast.Field:
			fn(s)
		case *ast.InlineFragment:
			eachField(s.SelectionSet, frags, active, fn)
		case *ast.FragmentSpread:
			if s.Name == nil || active[s.Name.Value] {
				continue
			}
			def, ok := frags[s.Name.Value].(*ast.FragmentDefinition)
			if !ok {
				continue
			}
			// `active` breaks the cycle a self-referential fragment would
			// create; such a document is invalid GraphQL but reaches here
			// before validation rejects it.
			active[s.Name.Value] = true
			eachField(def.SelectionSet, frags, active, fn)
			delete(active, s.Name.Value)
		}
	}
}

// ---- scalars ----

// timeScalar accepts RFC3339 or unix seconds and always serializes RFC3339 UTC.
var timeScalar = graphql.NewScalar(graphql.ScalarConfig{
	Name:        "Time",
	Description: "An instant, as RFC3339 (\"2025-07-01T00:00:00Z\") or unix seconds.",
	Serialize: func(v any) any {
		if t, ok := v.(time.Time); ok {
			return t.UTC().Format(time.RFC3339)
		}
		return nil
	},
	ParseValue: parseTime,
	ParseLiteral: func(v ast.Value) any {
		switch lit := v.(type) {
		case *ast.StringValue:
			return parseTime(lit.Value)
		case *ast.IntValue:
			return parseTime(lit.Value)
		}
		return nil
	},
})

func parseTime(v any) any {
	switch x := v.(type) {
	case time.Time:
		return x
	case string:
		x = strings.TrimSpace(x)
		if t, err := time.Parse(time.RFC3339, x); err == nil {
			return t
		}
		// ParseInt, not Sscanf: Sscanf stops at the first non-digit and reports
		// success, so "2025-07-01" — the most likely thing a human types — would
		// parse as the integer 2025 and silently become 1970-01-01.
		if secs, err := strconv.ParseInt(x, 10, 64); err == nil {
			return time.Unix(secs, 0).UTC()
		}
	case int:
		return time.Unix(int64(x), 0).UTC()
	case int64:
		return time.Unix(x, 0).UTC()
	case float64:
		return time.Unix(int64(x), 0).UTC()
	}
	return nil
}

// jsonScalar passes an already-decoded ClickHouse row through untouched.
var jsonScalar = graphql.NewScalar(graphql.ScalarConfig{
	Name:         "JSON",
	Description:  "An arbitrary JSON object.",
	Serialize:    func(v any) any { return v },
	ParseValue:   func(v any) any { return v },
	ParseLiteral: func(ast.Value) any { return nil },
})

// ---- name helpers ----

func snakeToCamel(s string) string {
	parts := strings.Split(s, "_")
	for i := 1; i < len(parts); i++ {
		parts[i] = upperFirst(parts[i])
	}
	return strings.Join(parts, "")
}

func upperFirst(s string) string {
	if s == "" {
		return s
	}
	return strings.ToUpper(s[:1]) + s[1:]
}

func lowerFirst(s string) string {
	if s == "" {
		return s
	}
	return strings.ToLower(s[:1]) + s[1:]
}
