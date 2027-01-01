package config

import (
	"bytes"
	"fmt"
	"os"
	"slices"
	"strings"

	"gopkg.in/yaml.v3"
)

// Config is the full proxy configuration, loaded from a YAML file. Secrets are
// always overridable from the environment so the file itself is commit-safe.
type Config struct {
	Listen              string        `yaml:"listen"`
	ClickHouse          ClickHouse    `yaml:"clickhouse"`
	MaxPoints           int           `yaml:"maxPoints"`
	HonorQueryHints     bool          `yaml:"honorQueryHints"`
	PassthroughRowLimit int           `yaml:"passthroughRowLimit"` // 0 disables
	Logging             Logging       `yaml:"logging"`
	Sentry              Sentry        `yaml:"sentry"`
	OTel                OTel          `yaml:"otel"`
	GraphQL             GraphQL       `yaml:"graphql"`
	IntervalLadder      []LadderEntry `yaml:"intervalLadder"`
	Families            []Family      `yaml:"families"`
}

// GraphQL configures the read-only GraphQL endpoint built from Families. The
// limits exist because the endpoint is public and unauthenticated: they bound
// the work one request can ask ClickHouse to do.
type GraphQL struct {
	Enabled     bool   `yaml:"enabled"`
	Path        string `yaml:"path"`
	MaxPoints   int    `yaml:"maxPoints"`   // ceiling on the maxPoints argument
	MaxSpanDays int    `yaml:"maxSpanDays"` // widest queryable time range
	// MaxRows caps the rows one generated query may return. Deliberately NOT
	// PassthroughRowLimit: that one is documented as safe to disable with 0 for
	// fully transparent proxying, which would leave this public endpoint with no
	// row bound at all.
	MaxRows int `yaml:"maxRows"`
	// MaxRequestRows caps the rows of all questions in one request together.
	// Without it maxRootFields multiplies MaxRows, and every row is held in memory
	// until the answer is written.
	MaxRequestRows int `yaml:"maxRequestRows"`
	// MaxHeldBytes caps what ClickHouse answered to all requests that are running
	// now. Decoded, an answer takes about 14 times its size in memory. A number of
	// requests wouldn't do: visitors come in bursts of many small ones.
	MaxHeldBytes int64 `yaml:"maxHeldBytes"`
	// SmallAtOnce and LargeAtOnce are how many questions ClickHouse works on at a time; the others
	// wait. One that needs more than SmallSeconds or SmallMemory bytes is large, see proxy/line.go.
	SmallAtOnce  int   `yaml:"smallAtOnce"`
	SmallSeconds int   `yaml:"smallSeconds"`
	SmallMemory  int64 `yaml:"smallMemory"`
	LargeAtOnce  int   `yaml:"largeAtOnce"`
	// MaxAnswerBytes caps ClickHouse's answer to one question.
	MaxAnswerBytes int64          `yaml:"maxAnswerBytes"`
	MaxFields      int            `yaml:"maxFields"` // in one document, with fragments filled in
	MaxRootFields  int            `yaml:"maxRootFields"`
	MaxDepth       int            `yaml:"maxDepth"`
	MaxBodyBytes   int64          `yaml:"maxBodyBytes"`
	TimeoutSeconds int            `yaml:"timeoutSeconds"`
	GenericTables  []GenericTable `yaml:"genericTables"`
}

// GenericTable opens one non-family table to the generic `table` query. Columns
// is an explicit allowlist: it keeps AggregateFunction state columns (which read
// as opaque bytes) and unbounded free-text columns out of the response.
type GenericTable struct {
	Table    string   `yaml:"table"`
	TimeCol  string   `yaml:"timeCol"`
	MaxLimit int      `yaml:"maxLimit"`
	Columns  []string `yaml:"columns"`
}

type ClickHouse struct {
	Upstream    string `yaml:"upstream"`
	User        string `yaml:"user"`
	PasswordEnv string `yaml:"passwordEnv"`
	Password    string `yaml:"-"` // only ever from the environment
}

type Logging struct {
	Level string `yaml:"level"`
}

type Sentry struct {
	DSN              string  `yaml:"dsn"`
	DSNEnv           string  `yaml:"dsnEnv"`
	Environment      string  `yaml:"environment"`
	Release          string  `yaml:"release"`
	TracesSampleRate float64 `yaml:"tracesSampleRate"`
}

type OTel struct {
	ServiceName string `yaml:"serviceName"`
}

// LadderEntry is one rung of the adaptive-sampling ladder: an interval (in
// minutes) paired with the tier that should serve a span landing on it.
type LadderEntry struct {
	Minutes int    `yaml:"minutes"`
	Tier    string `yaml:"tier"` // tier id: "raw" or a key in Family.Tiers
}

// Tier describes a materialized-view rollup table. Without a table the raw rows answer at that
// tier's widths: for small tables, which need no rollup.
type Tier struct {
	Table          string `yaml:"table"`
	TimeCol        string `yaml:"timeCol"`
	GranularityMin int    `yaml:"granularityMin"`
}

// Raw describes the underlying minutely table for a family.
type Raw struct {
	Table          string `yaml:"table"`
	TimeCol        string `yaml:"timeCol"`
	DeployedFilter string `yaml:"deployedFilter"` // value of run_status baked into the MVs ("" = none)
	// Filter is a SQL condition added to GraphQL queries on the raw table: rows the family's
	// charts must not count. Operator config, never request input.
	Filter string `yaml:"filter"`
}

// Metric maps a logical metric to its raw column and the AggregateFunction-state
// columns in the MVs. Count is used for count()/countMerge() style metrics that
// have no raw column.
type Metric struct {
	Raw      string `yaml:"raw"`
	Min      string `yaml:"min"`
	Max      string `yaml:"max"`
	Avg      string `yaml:"avg"`
	Quantile string `yaml:"quantile"`
	Count    string `yaml:"count"`
}

type Family struct {
	Name       string            `yaml:"name"`
	Raw        Raw               `yaml:"raw"`
	Tiers      map[string]Tier   `yaml:"tiers"`
	Metrics    map[string]Metric `yaml:"metrics"`
	Dimensions []string          `yaml:"dimensions"`
	// QuantileLevels are the levels the family's MVs were built with, i.e. the
	// argument to quantilesState(...). Reading a p50 back out requires merging
	// at exactly these levels, so they belong beside the column names rather
	// than hardcoded in two renderers.
	QuantileLevels []float64 `yaml:"quantileLevels"`
	// QuantileFunction is the kind of quantile states the rollups hold: quantiles
	// (the default) or quantilesBFloat16, which is smaller and more exact over
	// long times. One can't be read as the other.
	QuantileFunction string `yaml:"quantileFunction"`
	// RawOnlyDimensions names dimensions the MV tiers cannot answer correctly,
	// because the rollup groups by them but leaves them out of its sorting key —
	// AggregatingMergeTree then collapses distinct values into one row. Querying
	// one of these falls back to the raw table rather than returning a plausible
	// wrong answer. Must be a subset of Dimensions.
	RawOnlyDimensions []string `yaml:"rawOnlyDimensions"`
	// GraphQLOnly keeps the family out of the SQL rewriter, which routes
	// Grafana's passthrough queries by table name. It lets a GraphQL view read a
	// table another family already owns (e.g. failed rows, or columns the
	// rollups never stored) without changing how that table's queries rewrite.
	GraphQLOnly bool `yaml:"graphqlOnly"`
}

// QuantileMerge is the function that reads the family's quantile states.
func (f *Family) QuantileMerge() string { return f.QuantileFunction + "Merge" }

// MedianIndex is the 1-based position of the 0.5 level within QuantileLevels,
// which is the subscript that reads a p50 out of a quantilesMerge result.
// Returns -1 when 0.5 is absent.
func (f *Family) MedianIndex() int { return f.QuantileIndex(0.5) }

// QuantileIndex is the 1-based position of level within QuantileLevels, or -1
// when the rollup states were not built with it.
func (f *Family) QuantileIndex(level float64) int {
	for i, l := range f.QuantileLevels {
		if l == level {
			return i + 1
		}
	}
	return -1
}

// IsRawOnlyDimension reports whether a dimension column can only be served from
// the family's raw table.
func (f *Family) IsRawOnlyDimension(col string) bool {
	return slices.Contains(f.RawOnlyDimensions, col)
}

// Load reads and validates the config file, applying env overrides for secrets.
func Load(path string) (*Config, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read config %q: %w", path, err)
	}
	var c Config
	dec := yaml.NewDecoder(bytes.NewReader(raw))
	dec.KnownFields(true) // a misspelled setting stops the start instead of being ignored
	if err := dec.Decode(&c); err != nil {
		return nil, fmt.Errorf("parse config %q: %w", path, err)
	}
	c.applyEnv()
	c.applyDefaults()
	if err := c.validate(); err != nil {
		return nil, err
	}
	return &c, nil
}

func (c *Config) applyEnv() {
	if c.ClickHouse.PasswordEnv != "" {
		if v := os.Getenv(c.ClickHouse.PasswordEnv); v != "" {
			c.ClickHouse.Password = v
		}
	}
	// Standard env wins for telemetry secrets.
	if v := os.Getenv("SENTRY_DSN"); v != "" {
		c.Sentry.DSN = v
	} else if c.Sentry.DSNEnv != "" {
		if v := os.Getenv(c.Sentry.DSNEnv); v != "" {
			c.Sentry.DSN = v
		}
	}
	if v := os.Getenv("LOG_LEVEL"); v != "" {
		c.Logging.Level = v
	}
	if v := os.Getenv("OTEL_SERVICE_NAME"); v != "" {
		c.OTel.ServiceName = v
	}
}

func (c *Config) applyDefaults() {
	if c.Listen == "" {
		c.Listen = "127.0.0.1:8124"
	}
	if c.MaxPoints <= 0 {
		c.MaxPoints = 500
	}
	if c.Logging.Level == "" {
		c.Logging.Level = "info"
	}
	if c.OTel.ServiceName == "" {
		c.OTel.ServiceName = "adp-proxy"
	}
	if c.Sentry.Environment == "" {
		c.Sentry.Environment = "production"
	}
	g := &c.GraphQL
	if g.Path == "" {
		g.Path = "/graphql"
	}
	if g.MaxPoints <= 0 {
		g.MaxPoints = 5000
	}
	if g.MaxSpanDays <= 0 {
		g.MaxSpanDays = 400
	}
	if g.MaxRows <= 0 {
		g.MaxRows = 50000
	}
	if g.MaxRequestRows <= 0 {
		g.MaxRequestRows = g.MaxRows
	}
	if g.SmallAtOnce <= 0 {
		g.SmallAtOnce = 8
	}
	if g.SmallSeconds <= 0 {
		g.SmallSeconds = 2
	}
	if g.SmallMemory <= 0 {
		g.SmallMemory = 200_000_000
	}
	if g.LargeAtOnce <= 0 {
		g.LargeAtOnce = 2
	}
	if g.MaxHeldBytes <= 0 {
		g.MaxHeldBytes = 20_000_000
	}
	if g.MaxAnswerBytes <= 0 {
		g.MaxAnswerBytes = 8_000_000
	}
	if g.MaxFields <= 0 {
		g.MaxFields = 500
	}
	if g.MaxRootFields <= 0 {
		g.MaxRootFields = 10
	}
	if g.MaxDepth <= 0 {
		g.MaxDepth = 12
	}
	if g.MaxBodyBytes <= 0 {
		g.MaxBodyBytes = 64 << 10
	}
	if g.TimeoutSeconds <= 0 {
		g.TimeoutSeconds = 30
	}
	for i := range g.GenericTables {
		if g.GenericTables[i].MaxLimit <= 0 {
			g.GenericTables[i].MaxLimit = 5000
		}
	}
	for i := range c.Families {
		if len(c.Families[i].QuantileLevels) == 0 {
			c.Families[i].QuantileLevels = []float64{0.5, 0.9, 0.99}
		}
		if c.Families[i].QuantileFunction == "" {
			c.Families[i].QuantileFunction = "quantiles"
		}
	}
}

func (c *Config) validate() error {
	if c.ClickHouse.Upstream == "" {
		return fmt.Errorf("clickhouse.upstream is required")
	}
	if len(c.IntervalLadder) == 0 {
		return fmt.Errorf("intervalLadder must have at least one entry")
	}
	for _, e := range c.IntervalLadder {
		if e.Minutes <= 0 {
			return fmt.Errorf("intervalLadder entry has non-positive minutes")
		}
	}
	famTables := map[string]string{}
	famNames := map[string]bool{}
	for _, f := range c.Families {
		if f.Name == "" {
			return fmt.Errorf("family with table %q has no name", f.Raw.Table)
		}
		if f.Raw.Table == "" || f.Raw.TimeCol == "" {
			return fmt.Errorf("family %q: raw.table and raw.timeCol are required", f.Name)
		}
		// Both indexes the rewriter builds are keyed by these, and a map
		// assignment silently keeps the last writer — so a duplicate would route
		// queries into another family's metric map rather than failing loudly.
		if famNames[f.Name] {
			return fmt.Errorf("family %q is declared twice", f.Name)
		}
		famNames[f.Name] = true
		for _, tbl := range append([]string{f.Raw.Table}, tierTables(f.Tiers)...) {
			// Only the rewriter needs one family per table; GraphQL-only
			// families are queried by name and never routed by table.
			if f.GraphQLOnly {
				break
			}
			if prev, dup := famTables[tbl]; dup {
				return fmt.Errorf("table %q is claimed by both family %q and family %q", tbl, prev, f.Name)
			}
			famTables[tbl] = f.Name
		}
		// A median is read by merging at the state's own levels and indexing to
		// 0.5; without it there is nothing to index to.
		if f.MedianIndex() < 0 {
			return fmt.Errorf("family %q: quantileLevels %v must include 0.5", f.Name, f.QuantileLevels)
		}
		if f.QuantileFunction != "quantiles" && f.QuantileFunction != "quantilesBFloat16" {
			return fmt.Errorf("family %q: quantileFunction %q is neither quantiles nor quantilesBFloat16", f.Name, f.QuantileFunction)
		}
		for _, d := range f.RawOnlyDimensions {
			if !slices.Contains(f.Dimensions, d) {
				return fmt.Errorf("family %q: rawOnlyDimensions %q is not one of its dimensions", f.Name, d)
			}
		}
		for id, t := range f.Tiers {
			if t != (Tier{}) && (t.Table == "" || t.TimeCol == "" || t.GranularityMin <= 0) {
				return fmt.Errorf("family %q tier %q: needs table, timeCol and granularityMin, or none of them to count the raw rows", f.Name, id)
			}
		}
		// Every ladder tier id (other than raw) must resolve for every family.
		// Raw-only families (no tiers) are exempt: they stay on their raw table
		// and the proxy only widens the bucket interval.
		if len(f.Tiers) > 0 {
			for _, e := range c.IntervalLadder {
				if e.Tier == "raw" {
					continue
				}
				if _, ok := f.Tiers[e.Tier]; !ok {
					return fmt.Errorf("family %q is missing tier %q referenced by intervalLadder", f.Name, e.Tier)
				}
			}
		}
	}

	if !strings.HasPrefix(c.GraphQL.Path, "/") {
		return fmt.Errorf("graphql.path %q must start with /", c.GraphQL.Path)
	}
	seen := map[string]bool{}
	for _, g := range c.GraphQL.GenericTables {
		switch {
		case g.Table == "" || g.TimeCol == "":
			return fmt.Errorf("graphql.genericTables: table and timeCol are required")
		case len(g.Columns) == 0:
			return fmt.Errorf("graphql.genericTables %q: at least one column is required", g.Table)
		case seen[g.Table]:
			return fmt.Errorf("graphql.genericTables %q is listed twice", g.Table)
		}
		// A family table reached through the generic path would bypass the
		// interval ladder and return raw rows under a bare row cap.
		if fam, ok := famTables[g.Table]; ok {
			return fmt.Errorf("graphql.genericTables %q is already served by family %q", g.Table, fam)
		}
		seen[g.Table] = true
	}
	return nil
}

// Prepared says whether a rollup table answers at this tier, and not the raw rows.
func (f *Family) Prepared(tier string) bool {
	return f.Tiers[tier].Table != ""
}

// tierTables lists a family's tier tables in a stable order.
func tierTables(tiers map[string]Tier) []string {
	out := make([]string, 0, len(tiers))
	for _, t := range tiers {
		if t.Table != "" {
			out = append(out, t.Table)
		}
	}
	slices.Sort(out)
	return out
}
