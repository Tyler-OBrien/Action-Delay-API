package gql

import (
	"errors"
	"fmt"
	"slices"
	"strings"

	"adp-proxy/internal/config"

	"github.com/graphql-go/graphql/language/ast"
	"github.com/graphql-go/graphql/language/parser"
	"github.com/graphql-go/graphql/language/source"
)

const (
	maxQueryBytes      = 16 << 10 // the text alone, without the variables; the website's longest is under 5 KB
	maxQueryLines      = 200
	maxDefinitions     = 10  // operations and fragments
	maxInputs          = 400 // variables, arguments and the values in lists; the website sends under 200
	maxNestedArguments = 10  // below the top level only introspection takes any
)

var errDirectives = errors.New("directives are not supported")

// checkDocument limits a question before graphql-go sees it. Anyone can ask, and every root field
// is a question to ClickHouse, so maxRootFields matters most for that side.
//
// The other limits are for graphql-go. It validates the whole document before anything of ours
// runs, without a time limit, and parts of that are very slow: it compares all fields of one name
// with each other and prints their arguments for that, does the same with variables, copies nested
// values many times, and follows a fragment that uses itself until the stack is full, which ends
// the program. So everything it can meet is counted here, unused fragments too. Its parser is slow
// with deep nesting, and it reads the text again for the line number of every error, so length and
// lines come first.
//
// Two rules keep answers small: only root fields may be renamed, so one column can't be asked for
// under many names, and no field may be inside itself, so introspection can't go round in circles.
// ofType may: it leads to one type only.
//
// It returns the parsed question, with the names of its root fields for the trace.
func checkDocument(query string, cfg *config.GraphQL) (*document, error) {
	if len(query) > maxQueryBytes {
		return nil, fmt.Errorf("query is longer than %d KB; use variables for long lists", maxQueryBytes>>10)
	}
	if strings.Count(query, "\n")+strings.Count(query, "\r") > maxQueryLines {
		return nil, fmt.Errorf("query has more than %d lines", maxQueryLines)
	}
	doc, err := parser.Parse(parser.ParseParams{
		Source: source.NewSource(&source.Source{Body: []byte(query)}),
	})
	if err != nil {
		return nil, fmt.Errorf("could not parse query: %w", err)
	}
	if len(doc.Definitions) > maxDefinitions {
		return nil, fmt.Errorf("query has %d operations and fragments, the maximum is %d", len(doc.Definitions), maxDefinitions)
	}

	d := &document{ast: doc, cfg: cfg, fragments: map[string]*ast.FragmentDefinition{}}
	for _, def := range doc.Definitions {
		if f, ok := def.(*ast.FragmentDefinition); ok {
			if d.fragments[f.Name.Value] != nil {
				return nil, fmt.Errorf("fragment %q is there twice", f.Name.Value)
			}
			d.fragments[f.Name.Value] = f
		}
	}
	for _, def := range doc.Definitions {
		switch def := def.(type) {
		case *ast.OperationDefinition:
			if def.Operation != ast.OperationTypeQuery {
				return nil, fmt.Errorf("only query operations are supported, got %q", def.Operation)
			}
			err = d.operation(def)
		case *ast.FragmentDefinition:
			err = d.fragment(def)
		default:
			err = errors.New("only queries and fragments are supported")
		}
		if err != nil {
			return nil, err
		}
	}
	slices.Sort(d.roots)
	d.roots = slices.Compact(d.roots)
	return d, nil
}

// document is one GraphQL document, with counts of what is in it.
type document struct {
	ast       *ast.Document
	cfg       *config.GraphQL
	fragments map[string]*ast.FragmentDefinition

	fields, inputs, nestedArguments int
	roots                           []string // names of the root fields
}

func (d *document) operation(o *ast.OperationDefinition) error {
	if len(o.Directives) > 0 {
		return errDirectives
	}
	for _, v := range o.VariableDefinitions {
		if err := d.input(v.DefaultValue); err != nil {
			return err
		}
	}
	roots := 0
	return d.walk(o.SelectionSet, nil, &roots)
}

func (d *document) fragment(f *ast.FragmentDefinition) error {
	if len(f.Directives) > 0 {
		return errDirectives
	}
	if f.TypeCondition.Name.Value == "Query" {
		roots := 0
		return d.walk(f.SelectionSet, nil, &roots)
	}
	return d.walk(f.SelectionSet, nil, nil)
}

// walk counts what a selection holds. path has the fields around it. roots counts the root fields,
// and is nil inside a fragment that isn't for them.
func (d *document) walk(set *ast.SelectionSet, path []string, roots *int) error {
	if set == nil {
		return nil
	}
	for _, selection := range set.Selections {
		// A fragment is followed each time it is used, so this also ends one that uses itself.
		if d.fields++; d.fields > d.cfg.MaxFields {
			return fmt.Errorf("query selects too many fields, the maximum is %d", d.cfg.MaxFields)
		}
		var err error
		switch s := selection.(type) {
		case *ast.InlineFragment:
			if len(s.Directives) > 0 {
				return errDirectives
			}
			err = d.walk(s.SelectionSet, path, roots)
		case *ast.FragmentSpread:
			f := d.fragments[s.Name.Value]
			switch {
			case len(s.Directives) > 0:
				return errDirectives
			case f == nil:
				return fmt.Errorf("fragment %q is missing", s.Name.Value)
			}
			err = d.walk(f.SelectionSet, path, roots)
		case *ast.Field:
			err = d.field(s, path, roots)
		}
		if err != nil {
			return err
		}
	}
	return nil
}

func (d *document) field(f *ast.Field, path []string, roots *int) error {
	name := f.Name.Value
	if len(f.Directives) > 0 {
		return errDirectives
	}
	if len(path) == 0 && roots != nil {
		d.roots = append(d.roots, name)
		if *roots++; *roots > d.cfg.MaxRootFields {
			return fmt.Errorf("query selects too many root fields, the maximum is %d", d.cfg.MaxRootFields)
		}
	} else {
		if f.Alias != nil && f.Alias.Value != name {
			return fmt.Errorf("only top-level fields can have another name, but %q has one", name)
		}
		if d.nestedArguments += len(f.Arguments); d.nestedArguments > maxNestedArguments {
			return errors.New("only top-level fields can have arguments")
		}
	}
	if len(path) == d.cfg.MaxDepth {
		return fmt.Errorf("query has too many levels, the maximum is %d", d.cfg.MaxDepth)
	}
	if name != "ofType" && len(path) > 1 && slices.Contains(path[1:], name) {
		return fmt.Errorf("%q can't be used inside itself", name)
	}
	for _, a := range f.Arguments {
		if err := d.input(a.Value); err != nil {
			return err
		}
	}
	return d.walk(f.SelectionSet, append(path[:len(path):len(path)], name), roots)
}

// input counts a variable or an argument, with the values in its list. Nothing in the schema takes
// more than a list of single values.
func (d *document) input(value ast.Value) error {
	d.inputs++
	switch v := value.(type) {
	case *ast.ObjectValue:
		return errors.New("a value can't be an object")
	case *ast.ListValue:
		for _, item := range v.Values {
			switch item.(type) {
			case *ast.ObjectValue, *ast.ListValue:
				return errors.New("a list can only hold single values")
			}
		}
		d.inputs += len(v.Values)
	}
	if d.inputs > maxInputs {
		return fmt.Errorf("query has too many variables, arguments and values, the maximum is %d", maxInputs)
	}
	return nil
}
