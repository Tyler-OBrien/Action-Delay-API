package gql

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"sync/atomic"
	"time"

	"adp-proxy/internal/config"
	"adp-proxy/internal/obs"

	"github.com/graphql-go/graphql"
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
	held   atomic.Int64 // bytes of ClickHouse's answers to the requests that are running
}

func NewHandler(schema *Schema, cfg *config.GraphQL) *Handler {
	return &Handler{schema: schema, cfg: cfg}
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
	asked, err := checkDocument(r.Query, h.cfg)
	if err != nil {
		return h.fail(c, http.StatusBadRequest, err.Error())
	}
	trace.SpanFromContext(req.Context()).SetAttributes(obs.AskedKey.String(strings.Join(asked, " ")))

	ctx, cancel := context.WithTimeout(req.Context(), time.Duration(h.cfg.TimeoutSeconds)*time.Second)
	defer cancel()
	use := &usage{visitor: ctx, rowsLeft: h.cfg.MaxRequestRows, held: &h.held, maxHeld: h.cfg.MaxHeldBytes}
	defer use.release()

	result := graphql.Do(graphql.Params{
		Schema:         h.schema.Schema,
		RequestString:  r.Query,
		VariableValues: r.Variables,
		OperationName:  r.OperationName,
		// When its context ends, Do returns while its goroutine works on. This one doesn't
		// end, so the memory is free again when release says so. The questions end in time.
		Context: context.WithValue(context.WithoutCancel(ctx), usageKey{}, use),
	})

	// GraphQL reports field-level failures inside the body with a 200; only
	// transport-level problems use a non-200 status. Errors here are already
	// resolver messages, which are written to be safe to show a caller.
	return c.JSON(http.StatusOK, result)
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
