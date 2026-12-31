package gql

import (
	"fmt"
	"slices"

	"adp-proxy/internal/config"

	"github.com/graphql-go/graphql/language/ast"
	"github.com/graphql-go/graphql/language/parser"
	"github.com/graphql-go/graphql/language/source"
)

// maxWalkNodes caps the total selections any single document may make this
// package visit. Both walks below are linear in a well-formed document; the cap
// exists so that a pathological one cannot make them otherwise, and so the guard
// can never cost more than the query it is guarding.
const maxWalkNodes = 100_000

// checkDocument enforces the structural limits that must hold before execution
// begins. The endpoint is public and unauthenticated, so the cost of a request
// has to be bounded by inspection rather than by trust.
//
// The expensive dimension is not depth — the generated schema is only four
// levels deep — but breadth: every root field becomes its own ClickHouse query,
// so a document with a hundred aliased roots is a hundred scans. maxRootFields
// is the limit that matters; maxDepth catches pathological nesting cheaply.
//
// maxFields bounds what graphql-go does with the document. It compares all fields
// with each other when it validates, and builds an entry per field and row when it
// answers. The size of ClickHouse's answer says nothing about the second part when
// one column can be asked for under many names, so only root fields may be renamed.
//
// Both walks must resolve fragments. A limit that only counts what it can see
// syntactically is not a limit: wrapping the payload in `... on Query { … }`
// would otherwise pass with a root count of zero.
//
// It returns the names of the root fields, for the trace.
func checkDocument(query string, cfg *config.GraphQL) (roots []string, err error) {
	doc, err := parser.Parse(parser.ParseParams{
		Source: source.NewSource(&source.Source{Body: []byte(query)}),
	})
	if err != nil {
		return nil, fmt.Errorf("could not parse query: %w", err)
	}

	fragments := map[string]*ast.FragmentDefinition{}
	for _, def := range doc.Definitions {
		if f, ok := def.(*ast.FragmentDefinition); ok && f.Name != nil {
			fragments[f.Name.Value] = f
		}
	}

	for _, def := range doc.Definitions {
		op, ok := def.(*ast.OperationDefinition)
		if !ok {
			continue
		}
		// Read-only by construction: there are no mutation or subscription
		// roots, so anything else is rejected before it can be resolved.
		if op.Operation != "query" {
			return nil, fmt.Errorf("only query operations are supported, got %q", op.Operation)
		}
		if op.SelectionSet == nil {
			continue
		}

		w := &walker{fragments: fragments, budget: maxWalkNodes, memo: map[string]int{}}
		n := w.countRoots(op.SelectionSet, map[string]bool{})
		if n > cfg.MaxRootFields {
			return nil, fmt.Errorf("query selects %d root fields, the maximum is %d", n, cfg.MaxRootFields)
		}
		if w.exhausted {
			return nil, fmt.Errorf("query is too large to analyze")
		}
		roots = append(roots, w.roots...)

		w = &walker{fragments: fragments, budget: maxWalkNodes, memo: map[string]int{}}
		if d := w.depth(op.SelectionSet, map[string]bool{}, 0); d > cfg.MaxDepth {
			return nil, fmt.Errorf("query is %d levels deep, the maximum is %d", d, cfg.MaxDepth)
		}
		if w.exhausted {
			return nil, fmt.Errorf("query is too large to analyze")
		}
	}
	// Validation also visits operations and fragments that aren't used, so every
	// definition counts.
	w := &walker{fragments: fragments, budget: maxWalkNodes, memo: map[string]int{}}
	fields := 0
	for _, def := range doc.Definitions {
		switch d := def.(type) {
		case *ast.OperationDefinition:
			fields = addSat(fields, w.countFields(d.SelectionSet, map[string]bool{}, true))
		case *ast.FragmentDefinition:
			fields = addSat(fields, w.countFields(d.SelectionSet, map[string]bool{}, isQueryType(d.TypeCondition)))
		}
	}
	switch {
	case w.renamed != "":
		return nil, fmt.Errorf("only top-level fields can have another name, but %q has one", w.renamed)
	case fields > cfg.MaxFields:
		return nil, fmt.Errorf("query selects %d fields, the maximum is %d", fields, cfg.MaxFields)
	case w.exhausted:
		return nil, fmt.Errorf("query is too large to analyze")
	}

	slices.Sort(roots)
	return slices.Compact(roots), nil
}

// walker carries the shared state for one document walk: the fragment table, a
// node budget, and (for depth) a per-fragment memo.
type walker struct {
	fragments map[string]*ast.FragmentDefinition
	budget    int
	exhausted bool
	memo      map[string]int // fragment name -> relative depth
	roots     []string       // names of the root fields countRoots found
	renamed   string         // a field below the root with another name, if countFields found one
}

// spend draws one node from the budget, reporting whether the walk may continue.
func (w *walker) spend() bool {
	if w.budget <= 0 {
		w.exhausted = true
		return false
	}
	w.budget--
	return true
}

// countSaturation caps counted root fields. Any value at the cap is already
// orders of magnitude past MaxRootFields, so saturating there keeps a fragment
// DAG that doubles at every level from overflowing the arithmetic.
const countSaturation = 1 << 30

// countRoots counts the fields an operation actually resolves at the root,
// looking through inline fragments and spreads. Each one is a separate
// ClickHouse query, which is what maxRootFields is really limiting.
//
// A fragment's contribution is memoised: it does not depend on where the
// fragment was spread from. Without that, a fragment DAG that spreads each of
// its children twice expands as a tree rather than a graph, and counting it
// costs as much as the attack it is meant to reject.
func (w *walker) countRoots(set *ast.SelectionSet, active map[string]bool) int {
	if set == nil {
		return 0
	}
	n := 0
	for _, sel := range set.Selections {
		if !w.spend() {
			return n
		}
		switch s := sel.(type) {
		case *ast.Field:
			n++
			if s.Name != nil {
				w.roots = append(w.roots, s.Name.Value)
			}
		case *ast.InlineFragment:
			n = addSat(n, w.countRoots(s.SelectionSet, active))
		case *ast.FragmentSpread:
			if s.Name == nil {
				continue
			}
			name := s.Name.Value
			// A fragment may legitimately be spread twice in sibling positions,
			// and each spread resolves fields that cost a query — so only a
			// spread that is already being expanded (a cycle) is skipped.
			if active[name] {
				continue
			}
			f, ok := w.fragments[name]
			if !ok {
				continue
			}
			if c, done := w.memo[name]; done {
				n = addSat(n, c)
				continue
			}
			active[name] = true
			c := w.countRoots(f.SelectionSet, active)
			delete(active, name)
			w.memo[name] = c
			n = addSat(n, c)
		}
	}
	return n
}

// countFields counts every field below a selection set, once for each time that a
// fragment with it is used. root says whether the set holds root fields.
func (w *walker) countFields(set *ast.SelectionSet, active map[string]bool, root bool) int {
	if set == nil {
		return 0
	}
	n := 0
	for _, sel := range set.Selections {
		if !w.spend() {
			return n
		}
		switch s := sel.(type) {
		case *ast.Field:
			if !root && s.Alias != nil && s.Name != nil && s.Alias.Value != s.Name.Value {
				w.renamed = s.Name.Value
			}
			n = addSat(n, addSat(1, w.countFields(s.SelectionSet, active, false)))
		case *ast.InlineFragment:
			n = addSat(n, w.countFields(s.SelectionSet, active, root))
		case *ast.FragmentSpread:
			if s.Name == nil || active[s.Name.Value] {
				continue
			}
			name := s.Name.Value
			f, ok := w.fragments[name]
			if !ok {
				continue
			}
			c, done := w.memo[name]
			if !done {
				active[name] = true
				c = w.countFields(f.SelectionSet, active, isQueryType(f.TypeCondition))
				delete(active, name)
				w.memo[name] = c
			}
			n = addSat(n, c)
		}
	}
	return n
}

// isQueryType says whether a fragment is for root fields. One for another type can't
// be used there, validation sees to that.
func isQueryType(t *ast.Named) bool { return t != nil && t.Name != nil && t.Name.Value == "Query" }

func addSat(a, b int) int {
	if a+b >= countSaturation || a+b < a {
		return countSaturation
	}
	return a + b
}

// depth returns how many levels a selection set nests, following spreads.
//
// A fragment's depth is memoised because it does not depend on where the
// fragment was spread from. Without that, a chain of fragments each spreading
// the next twice re-expands as a tree — 2^n visits from a few hundred bytes,
// which turns this guard into the denial of service it exists to prevent.
func (w *walker) depth(set *ast.SelectionSet, active map[string]bool, level int) int {
	if set == nil {
		return level
	}
	deepest := level
	for _, sel := range set.Selections {
		if !w.spend() {
			return deepest
		}
		var d int
		switch s := sel.(type) {
		case *ast.Field:
			d = w.depth(s.SelectionSet, active, level+1)
		case *ast.InlineFragment:
			d = w.depth(s.SelectionSet, active, level+1)
		case *ast.FragmentSpread:
			if s.Name == nil {
				continue
			}
			name := s.Name.Value
			// `active` breaks the cycle a self-referential fragment would
			// create. Such a document is invalid GraphQL, but it reaches this
			// function before validation would reject it.
			if active[name] {
				continue
			}
			f, ok := w.fragments[name]
			if !ok {
				continue
			}
			if rel, done := w.memo[name]; done {
				d = level + rel
				break
			}
			active[name] = true
			d = w.depth(f.SelectionSet, active, level+1)
			delete(active, name)
			w.memo[name] = d - level
		}
		if d > deepest {
			deepest = d
		}
	}
	return deepest
}
