package lookingglass

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/netip"
	"slices"
	"time"

	"github.com/graphql-go/graphql"
	"github.com/graphql-go/graphql/language/ast"
	"github.com/graphql-go/graphql/language/parser"
	"github.com/labstack/echo/v4"
)

const (
	maxGraphQLBody  = 8 << 10
	maxGraphQLRoots = 2 // runs wait for their results one after another, so this also bounds the time
	maxGraphQLDepth = 14
	maxGraphQLNodes = 1000

	maxGraphQLQueries = 2 // worked on at once
	graphQLQueryWait  = time.Second
)

type clientContextKey struct{}

func clientFrom(ctx context.Context) netip.Addr {
	addr, _ := ctx.Value(clientContextKey{}).(netip.Addr)
	return addr
}

// addGraphQL serves /graphql. Its fields go through the same Start and Find as the REST API, so
// the rules and limits are the same and every run in a document counts as one.
func (s *Service) addGraphQL(e *echo.Echo) error {
	schema, err := s.graphQLSchema()
	if err != nil {
		return err
	}
	e.POST("/graphql", func(c echo.Context) error {
		var body struct {
			Query         string          `json:"query"`
			OperationName string          `json:"operationName"`
			Variables     map[string]any  `json:"variables"`
			Extensions    json.RawMessage `json:"extensions"` // sent by some clients; not used
		}
		if err := readJSON(c, maxGraphQLBody, &body); err != nil {
			return graphQLError(c, err)
		}
		document, err := checkDocument(body.Query)
		if err != nil {
			return graphQLError(c, invalid("%s", err))
		}
		ctx := context.WithValue(c.Request().Context(), clientContextKey{}, clientAddress(c.Request()))
		result, err := s.runDocument(isMutation(document, body.OperationName), graphql.Params{Schema: schema, RequestString: body.Query,
			OperationName: body.OperationName, VariableValues: body.Variables, Context: ctx})
		if err != nil {
			return graphQLError(c, err)
		}
		return writeJSON(c, http.StatusOK, result)
	})
	return nil
}

// runDocument lets only maxGraphQLQueries queries run at once. A mutation takes no place: it
// spends nearly all of its time waiting for locations, and the limits on runs apply to it.
func (s *Service) runDocument(mutation bool, params graphql.Params) (*graphql.Result, error) {
	if !mutation {
		select {
		case s.queries <- struct{}{}:
			defer func() { <-s.queries }()
		case <-time.After(graphQLQueryWait):
			return nil, &Error{Status: http.StatusServiceUnavailable, Code: "busy", RetryAfter: graphQLQueryWait, Message: "Too many queries are being answered right now"}
		}
	}
	return graphql.Do(params), nil
}

// isMutation says whether the operation that would run is a mutation. Without a name the library
// only runs a document that has a single operation.
func isMutation(document *ast.Document, operationName string) bool {
	return slices.ContainsFunc(document.Definitions, func(d ast.Node) bool {
		o, ok := d.(*ast.OperationDefinition)
		return ok && o.Operation == ast.OperationTypeMutation && (operationName == "" || o.Name != nil && o.Name.Value == operationName)
	})
}

// graphQLError has the shape GraphQL clients expect instead of the REST API's.
func graphQLError(c echo.Context, err error) error {
	e := asError(err)
	return writeJSON(c, e.Status, map[string]any{"errors": []map[string]any{{"message": e.Message, "extensions": e.Extensions()}}})
}

// checkDocument bounds the work a document can ask for before anything runs. Two rules make the
// answer no bigger than the schema: only root fields may have an alias, so a field cannot be
// repeated under other names, and no field may sit inside itself, so introspection cannot go
// round in circles. ofType is exempt: it never branches.
func checkDocument(query string) (*ast.Document, error) {
	document, err := parser.Parse(parser.ParseParams{Source: query})
	if err != nil {
		return nil, errors.New("the query could not be parsed")
	}
	fragments := map[string]*ast.FragmentDefinition{}
	for _, d := range document.Definitions {
		if f, ok := d.(*ast.FragmentDefinition); ok {
			fragments[f.Name.Value] = f
		}
	}
	nodes := 0
	var walk func(set *ast.SelectionSet, path []string, roots *int) error
	walk = func(set *ast.SelectionSet, path []string, roots *int) error {
		if set == nil {
			return nil
		}
		for _, selection := range set.Selections {
			// Fragments are followed each time they are used, so this also ends circular ones
			if nodes++; nodes > maxGraphQLNodes {
				return errors.New("the query is too large")
			}
			switch v := selection.(type) {
			case *ast.InlineFragment:
				if err := walk(v.SelectionSet, path, roots); err != nil {
					return err
				}
			case *ast.FragmentSpread:
				if f := fragments[v.Name.Value]; f != nil {
					if err := walk(f.SelectionSet, path, roots); err != nil {
						return err
					}
				}
			case *ast.Field:
				name := v.Name.Value
				if len(path) == 0 {
					if *roots++; *roots > maxGraphQLRoots {
						return fmt.Errorf("a query can have %d top-level fields", maxGraphQLRoots)
					}
				} else if v.Alias != nil {
					return errors.New("only top-level fields can have an alias")
				}
				if len(path) == maxGraphQLDepth {
					return fmt.Errorf("the query is more than %d levels deep", maxGraphQLDepth)
				}
				// The top-level field is left out: nothing leads back to one, and http holds an http
				if name != "ofType" && len(path) > 1 && slices.Contains(path[1:], name) {
					return fmt.Errorf("%s cannot be used inside itself", name)
				}
				if err := walk(v.SelectionSet, append(path[:len(path):len(path)], name), roots); err != nil {
					return err
				}
			}
		}
		return nil
	}
	for _, d := range document.Definitions {
		roots := 0
		switch d := d.(type) {
		case *ast.OperationDefinition:
			if err := walk(d.SelectionSet, nil, &roots); err != nil {
				return nil, err
			}
		case *ast.FragmentDefinition: // unused ones are still validated by the library
			unused := -maxGraphQLNodes
			if err := walk(d.SelectionSet, nil, &unused); err != nil {
				return nil, err
			}
		}
	}
	return document, nil
}

func (s *Service) graphQLSchema() (graphql.Schema, error) {
	object := func(name, description string, fields graphql.Fields) *graphql.Object {
		return graphql.NewObject(graphql.ObjectConfig{Name: name, Description: description, Fields: fields})
	}
	field := func(t graphql.Output, description string) *graphql.Field {
		return &graphql.Field{Type: t, Description: description}
	}
	always := func(t graphql.Type) graphql.Output { return graphql.NewNonNull(t) }
	listOf := func(t graphql.Type) graphql.Output {
		return graphql.NewNonNull(graphql.NewList(graphql.NewNonNull(t)))
	}
	text, integer, number, flag := graphql.String, graphql.Int, graphql.Float, graphql.Boolean

	location := object("Location", "A place checks run from.", graphql.Fields{
		"code": field(always(text), ""), "name": field(always(text), ""), "region": field(always(text), ""),
		"provider": field(always(text), ""), "asn": field(always(integer), ""), "latitude": field(always(number), ""),
		"longitude": field(always(number), ""), "ipv6": field(always(flag), ""), "available": field(always(flag), "Whether it can take checks right now."),
	})
	header := object("Header", "", graphql.Fields{"name": field(always(text), ""), "value": field(always(text), "")})
	timings := object("Timings", "The phases of a request, in milliseconds.", graphql.Fields{
		"dns": field(always(number), ""), "connect": field(always(number), ""), "tls": field(always(number), ""),
		"firstByte": field(always(number), "From sending the request to the first byte of the answer."), "body": field(always(number), ""),
	})
	httpType := object("HttpResult", "", graphql.Fields{
		"statusCode": field(always(integer), ""), "protocol": field(always(text), ""), "remoteIp": field(always(text), ""),
		"timings": field(always(timings), ""), "headers": field(listOf(header), ""),
		"headersCut": field(flag, "Set when there were too many headers to keep."),
		"bytesRead":  field(always(integer), "Body bytes read, as sent, up to 2 MB."),
		"bodyCut":    field(text, `Set when reading stopped before the end: "size" (at 2 MB), "time" (it took too long) or "error" (it broke off).`),
	})
	answer := object("Answer", "", graphql.Fields{
		"name": field(always(text), ""), "type": field(always(text), ""), "ttl": field(always(integer), ""), "value": field(always(text), ""),
	})
	dnsType := object("DnsResult", "", graphql.Fields{"code": field(always(text), "Such as NOERROR or NXDOMAIN."), "answers": field(listOf(answer), "")})
	pingType := object("PingResult", "", graphql.Fields{
		"remoteIp": field(always(text), ""), "sent": field(always(integer), ""), "received": field(always(integer), ""),
		"min": field(always(number), ""), "avg": field(always(number), ""), "max": field(always(number), ""),
	})
	failure := object("Failure", "", graphql.Fields{
		"kind": field(always(text), "timeout, connect, dns, tls, protocol, refused, busy, offline or internal."), "message": field(always(text), ""),
	})
	result := object("Result", "One location's part of a run.", graphql.Fields{
		"location": field(always(text), ""), "status": field(always(text), "pending, ok or failed."),
		"ms":    field(number, "Time to the first byte (http), to the answer (dns), or the average (ping)."),
		"error": field(failure, ""), "http": field(httpType, ""), "dns": field(dnsType, ""), "ping": field(pingType, ""),
	})
	summary := object("Summary", "", graphql.Fields{
		"locations": field(always(integer), ""), "ok": field(always(integer), ""), "failed": field(always(integer), ""),
		"fastest": field(number, ""), "median": field(number, ""), "slowest": field(number, ""),
	})
	runType := object("Run", "", graphql.Fields{
		"id": field(always(text), ""), "url": field(always(text), "Where the results can be seen for an hour."),
		"type": field(always(text), ""), "target": field(always(text), ""), "ipVersion": field(always(integer), "4, 6, or 0 for either."),
		"locations": field(listOf(text), ""), "method": field(text, ""), "record": field(text, ""), "resolver": field(text, ""), "packets": field(integer, ""),
		"createdAt": field(always(text), ""), "expiresAt": field(always(text), ""), "complete": field(always(flag), ""),
		"summary": field(always(summary), ""), "results": field(listOf(result), ""),
	})

	start := func(kind, targetArgument string, extra graphql.FieldConfigArgument) *graphql.Field {
		arguments := graphql.FieldConfigArgument{
			targetArgument: {Type: graphql.NewNonNull(text)},
			"locations":    {Type: graphql.NewList(graphql.NewNonNull(text)), Description: `Location codes, region codes, "all" (the default) or "spread".`},
		}
		for name, a := range extra {
			arguments[name] = a
		}
		return &graphql.Field{Type: graphql.NewNonNull(runType), Args: arguments, Description: "Runs a check and waits for every location.",
			Resolve: func(p graphql.ResolveParams) (any, error) {
				req := Request{Type: kind}
				req.Target, _ = p.Args[targetArgument].(string)
				req.IPVersion, _ = p.Args["ipVersion"].(int)
				req.Method, _ = p.Args["method"].(string)
				req.Record, _ = p.Args["record"].(string)
				req.Resolver, _ = p.Args["resolver"].(string)
				req.Packets, _ = p.Args["packets"].(int)
				if list, ok := p.Args["locations"].([]any); ok {
					for _, l := range list {
						code, _ := l.(string)
						req.Locations = append(req.Locations, code)
					}
				}
				run, err := s.Start(clientFrom(p.Context), req)
				if err != nil {
					return nil, asError(err)
				}
				if err := run.Wait(p.Context); err != nil {
					return nil, err
				}
				return asMap(s.view(run))
			}}
	}
	argument := func(t graphql.Input) *graphql.ArgumentConfig { return &graphql.ArgumentConfig{Type: t} }
	return graphql.NewSchema(graphql.SchemaConfig{
		Query: object("Query", "", graphql.Fields{
			"locations": {Type: listOf(location), Resolve: func(graphql.ResolveParams) (any, error) { return s.fleet.Locations(), nil }},
			"run": {Type: runType, Args: graphql.FieldConfigArgument{"id": argument(graphql.NewNonNull(text))}, Description: "A run from the last hour, finished or not.",
				Resolve: func(p graphql.ResolveParams) (any, error) {
					id, _ := p.Args["id"].(string)
					run, err := s.Find(id)
					if err != nil {
						return nil, asError(err)
					}
					return asMap(s.view(run))
				}},
		}),
		Mutation: object("Mutation", "Each field is one run and counts as one against the limits.", graphql.Fields{
			"http": start(typeHTTP, "url", graphql.FieldConfigArgument{"method": argument(text), "ipVersion": argument(integer)}),
			"dns":  start(typeDNS, "name", graphql.FieldConfigArgument{"record": argument(text), "resolver": argument(text)}),
			"ping": start(typePing, "host", graphql.FieldConfigArgument{"packets": argument(integer), "ipVersion": argument(integer)}),
		}),
	})
}

// asMap gives GraphQL the same names and values as the REST API's JSON.
func asMap(v RunView) (out map[string]any, err error) {
	body, err := json.Marshal(v)
	if err != nil {
		return nil, err
	}
	return out, json.Unmarshal(body, &out)
}
