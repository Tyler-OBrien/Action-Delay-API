package gql

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"sync/atomic"
	"time"

	"adp-proxy/internal/config"
	"adp-proxy/internal/obs"

	"github.com/graphql-go/graphql"
	"github.com/graphql-go/graphql/gqlerrors"
	"github.com/labstack/echo/v4"
	"go.opentelemetry.io/otel/trace"
)

// request is the standard GraphQL-over-HTTP POST body.
type request struct {
	Query         string         `json:"query"`
	OperationName string         `json:"operationName"`
	Variables     map[string]any `json:"variables"`
}

// Handler serves the generated schema.
type Handler struct {
	schema *Schema
	cfg    *config.GraphQL
	held   atomic.Int64  // bytes of the large answers to the requests that are running
	checks chan struct{} // a place for each long question that is being checked
}

const (
	longQuery = 8 << 10 // bytes
	maxChecks = 2       // of long ones at once
	checkWait = 5 * time.Second
)

func NewHandler(schema *Schema, cfg *config.GraphQL) *Handler {
	return &Handler{schema: schema, cfg: cfg, checks: make(chan struct{}, maxChecks)}
}

// Register mounts the endpoint. It must be called before the proxy's catch-all
// route so the path is not swallowed and forwarded to ClickHouse.
//
// Every method is claimed, not just POST. Echo's router backtracks to an
// any-method route when the matched node has no handler for the method, so
// registering POST alone would send `GET /graphql` to the proxy's `/*` handler
// — which would hand ClickHouse an empty query. Claiming the path lets this
// package answer 405 itself.
func (h *Handler) Register(e *echo.Echo) {
	// Any, not POST: Echo registers every method here, which is what claims the
	// path. Registering POST alone would leave the other methods to fall through.
	e.Any(h.cfg.Path, func(c echo.Context) error {
		if c.Request().Method == http.MethodPost {
			return h.serve(c)
		}
		c.Response().Header().Set(echo.HeaderAllow, http.MethodPost)
		return h.fail(c, http.StatusMethodNotAllowed, "this endpoint accepts POST only")
	})
}

func (h *Handler) serve(c echo.Context) error {
	req := c.Request()

	body, err := io.ReadAll(io.LimitReader(req.Body, h.cfg.MaxBodyBytes+1))
	if err != nil {
		return h.fail(c, http.StatusBadRequest, "could not read request body")
	}
	if int64(len(body)) > h.cfg.MaxBodyBytes {
		return h.fail(c, http.StatusRequestEntityTooLarge, "query too large")
	}

	// Batched operations (a JSON array of requests) multiply the work one
	// request can cause, and nothing here needs them.
	if first := firstNonSpace(body); first == '[' {
		return h.fail(c, http.StatusBadRequest, "batched queries are not supported; send one operation per request")
	}

	var r request
	if err := json.Unmarshal(body, &r); err != nil {
		return h.fail(c, http.StatusBadRequest, "request body is not valid JSON")
	}
	if r.Query == "" {
		return h.fail(c, http.StatusBadRequest, "query is required")
	}
	document, wrong, err := h.check(req.Context(), r.Query)
	switch {
	case errors.Is(err, errManyChecks):
		return h.fail(c, http.StatusServiceUnavailable, err.Error())
	case err != nil:
		return h.fail(c, http.StatusBadRequest, err.Error())
	}
	trace.SpanFromContext(req.Context()).SetAttributes(obs.AskedKey.String(strings.Join(document.roots, " ")))
	if len(wrong) > 0 {
		return c.JSON(http.StatusOK, &graphql.Result{Errors: wrong})
	}

	ctx, cancel := context.WithTimeout(req.Context(), time.Duration(h.cfg.TimeoutSeconds)*time.Second)
	defer cancel()
	use := &usage{visitor: ctx, rowsLeft: h.cfg.MaxRequestRows, held: &h.held, maxHeld: h.cfg.MaxHeldBytes, free: h.cfg.LargeAnswerBytes}
	defer use.release()

	result := graphql.Execute(graphql.ExecuteParams{
		Schema:        h.schema.Schema,
		AST:           document.ast,
		Args:          r.Variables,
		OperationName: r.OperationName,
		// When its context ends, Execute returns while its goroutine works on. This one doesn't
		// end, so the memory is free again when release says so. The questions end in time.
		Context: context.WithValue(context.WithoutCancel(ctx), usageKey{}, use),
	})

	// GraphQL reports field-level failures inside the body with a 200; only
	// transport-level problems use a non-200 status. Errors here are already
	// resolver messages, which are written to be safe to show a caller.
	return c.JSON(http.StatusOK, result)
}

var errManyChecks = errors.New("too many long queries at once; try again")

// check parses and validates a question. Long ones take turns: one that is wrong in many places
// takes up to 0.2 s of a processor core, and the time limit doesn't apply to it. wrong is what
// the validation found.
func (h *Handler) check(ctx context.Context, query string) (_ *document, wrong []gqlerrors.FormattedError, err error) {
	if len(query) > longQuery {
		ctx, cancel := context.WithTimeout(ctx, checkWait)
		defer cancel()
		select {
		case h.checks <- struct{}{}:
			defer func() { <-h.checks }()
		case <-ctx.Done():
			return nil, nil, errManyChecks
		}
	}
	document, err := checkDocument(query, h.cfg)
	if err != nil {
		return nil, nil, err
	}
	return document, graphql.ValidateDocument(&h.schema.Schema, document.ast, nil).Errors, nil
}

// fail writes a GraphQL-shaped error envelope. The handler owns its response
// rather than returning an error to Echo, whose handler would emit a different
// shape than a GraphQL client expects.
func (h *Handler) fail(c echo.Context, status int, msg string) error {
	return c.JSON(status, map[string]any{
		"errors": []map[string]any{{"message": msg}},
	})
}

func firstNonSpace(b []byte) byte {
	for _, ch := range b {
		switch ch {
		case ' ', '\t', '\r', '\n':
			continue
		default:
			return ch
		}
	}
	return 0
}
