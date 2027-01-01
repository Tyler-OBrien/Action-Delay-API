package lookingglass

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime"
	"net"
	"net/http"
	"net/netip"
	"strconv"
	"strings"
	"time"

	"github.com/labstack/echo/v4"
	"github.com/prometheus/client_golang/prometheus"
)

// Options configure New.
type Options struct {
	Asker        Asker
	LocationsURL string // the REST API's list of locations
	RosterURL    string // the health check service's roster
	// Only, when not empty, limits the site to these location codes.
	Only           []string
	BlockedDomains []string
	BlockedTargets []string
	PublicURL      string // such as https://probe.chaika.me
	Contact        string // shown to site owners who want to be left alone: an address or a URL
	Off            bool   // refuse every check, but keep the pages up
	GraphQL        bool
	Logger         *slog.Logger
	Metrics        prometheus.Registerer
}

const maxRequestBody = 4 << 10

// Site is the service and its HTTP side.
type Site struct {
	*Service
	Fleet   *Fleet
	Handler http.Handler
}

// New builds the site. Fleet.Run and Service.Sweep must be running for it to be of use.
func New(o Options) (*Site, error) {
	block, err := newBlockList(o.BlockedDomains, o.BlockedTargets)
	if err != nil {
		return nil, err
	}
	fleet := &Fleet{asker: o.Asker, logger: o.Logger, http: &http.Client{}, locationsURL: o.LocationsURL, rosterURL: o.RosterURL, only: o.Only}
	s := &Service{fleet: fleet, asker: o.Asker, logger: o.Logger, metrics: newMetrics(o.Metrics, fleet), block: block, blocked: cidrs(block.targets),
		publicURL: strings.TrimSuffix(o.PublicURL, "/"), off: o.Off,
		queries: make(chan struct{}, maxGraphQLQueries), limits: newLimiter(), runs: map[string]*Run{}, recent: map[string]*Run{}}

	e := echo.New()
	e.HTTPErrorHandler = s.writeError
	e.Use(protect)
	e.POST("/v1/probes", s.postProbe)
	e.GET("/v1/probes/:id", s.getProbe)
	e.GET("/v1/locations", s.getLocations)
	// The monitoring scrapes this through the public host name, which shows that the whole way here works.
	e.GET("/health", func(c echo.Context) error {
		c.Response().Header().Set("Cache-Control", "no-store")
		return c.String(http.StatusOK, "looking_glass_up 1\n")
	})
	if err := s.addPages(e, o); err != nil {
		return nil, err
	}
	if err := s.addMCP(e); err != nil {
		return nil, err
	}
	s.addA2A(e)
	if o.GraphQL {
		if err := s.addGraphQL(e); err != nil {
			return nil, err
		}
	}
	return &Site{Service: s, Fleet: fleet, Handler: e}, nil
}

// protect sets the headers every answer has, and stops a panic from ending the connection without
// one. Nothing that starts a check or holds a result has Access-Control-Allow-Origin: other sites
// must not be able to spend their visitors' limits.
func protect(next echo.HandlerFunc) echo.HandlerFunc {
	return func(c echo.Context) (err error) {
		h := c.Response().Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "strict-origin-when-cross-origin")
		// api.tobrien.me is Umami, the page statistics: its script and where that reports to.
		h.Set("Content-Security-Policy", "default-src 'none'; script-src 'self' https://api.tobrien.me; style-src 'self'; img-src 'self'; connect-src 'self' https://api.tobrien.me; "+
			"base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
		defer func() {
			if r := recover(); r != nil {
				err = fmt.Errorf("panic: %v", r)
			}
		}()
		return next(c)
	}
}

func (s *Service) postProbe(c echo.Context) error {
	var req Request
	if err := readJSON(c, maxRequestBody, &req); err != nil {
		return err
	}
	run, err := s.Start(clientAddress(c.Request()), req)
	if err != nil {
		return err
	}
	if wantsStream(c.Request()) {
		return s.stream(c, run)
	}
	if err := run.Wait(c.Request().Context()); err != nil {
		return err
	}
	if wantsMarkdown(c.Request()) {
		c.Response().Header().Set("Cache-Control", "no-store")
		return writeMarkdown(c, s.markdown(run))
	}
	return writeData(c, s.view(run))
}

func (s *Service) getProbe(c echo.Context) error {
	run, err := s.Find(c.Param("id"))
	if err != nil {
		return err
	}
	if wantsStream(c.Request()) {
		return s.stream(c, run)
	}
	if wantsMarkdown(c.Request()) {
		return s.showMarkdown(c, run)
	}
	c.Response().Header().Set("Vary", "Accept")
	if run.Complete() {
		c.Response().Header().Set("Cache-Control", "public, max-age=300")
	}
	return writeData(c, s.view(run))
}

// showMarkdown is a kept run for a program that would rather read than parse. It is never cached,
// because a cache may not keep the two kinds of answer apart.
func (s *Service) showMarkdown(c echo.Context, run *Run) error {
	c.Response().Header().Set("Vary", "Accept")
	c.Response().Header().Set("Cache-Control", "no-store")
	return writeMarkdown(c, s.markdown(run))
}

func (s *Service) getLocations(c echo.Context) error {
	c.Response().Header().Set("Cache-Control", "public, max-age=60")
	locations := s.fleet.Locations()
	if locations == nil {
		locations = []Location{}
	}
	return writeData(c, locations)
}

// readJSON insists on a JSON content type. A page on another site can only send one after asking
// permission, which it does not get, so it cannot make its visitors' browsers run checks.
func readJSON(c echo.Context, limit int64, v any) error {
	body, err := readBody(c, limit)
	if err != nil {
		return err
	}
	return decode(body, v)
}

func readBody(c echo.Context, limit int64) ([]byte, error) {
	r := c.Request()
	if kind, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type")); kind != "application/json" {
		return nil, &Error{Status: http.StatusUnsupportedMediaType, Code: "invalid_request", Message: "Send JSON, with Content-Type: application/json"}
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, limit+1))
	if err != nil {
		return nil, invalid("The request body could not be read")
	}
	if int64(len(body)) > limit {
		return nil, &Error{Status: http.StatusRequestEntityTooLarge, Code: "invalid_request", Message: fmt.Sprintf("The request body is larger than %d KB", limit>>10)}
	}
	return body, nil
}

// decode refuses fields it does not know, which would otherwise be dropped silently.
func decode(body []byte, v any) error {
	decoder := json.NewDecoder(bytes.NewReader(body))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(v); err != nil {
		return invalid("The request body is not valid: %s", strings.TrimPrefix(err.Error(), "json: "))
	}
	if decoder.More() {
		return invalid("The request body holds more than one JSON value")
	}
	return nil
}

const typeNDJSON = "application/x-ndjson"

func wantsStream(r *http.Request) bool { return strings.Contains(r.Header.Get("Accept"), typeNDJSON) }

// stream writes one JSON value a line: {"run": …} with what is known at the start, {"result": …}
// as each location finishes, and {"run": …} again at the end.
func (s *Service) stream(c echo.Context, run *Run) error {
	h := c.Response().Header()
	h.Set("Content-Type", typeNDJSON)
	h.Set("Cache-Control", "no-store, no-transform")
	h.Set("X-Accel-Buffering", "no") // for a proxy that would hold the lines back
	c.Response().WriteHeader(http.StatusOK)
	line := func(name string, v any) error {
		body, err := encode(map[string]any{name: v})
		if err != nil {
			return err
		}
		if _, err = c.Response().Write(append(body, '\n')); err != nil {
			return err
		}
		c.Response().Flush()
		return nil
	}
	if err := line("run", s.view(run)); err != nil {
		return nil // the caller is gone
	}
	for sent := 0; ; {
		news, complete, changed := run.after(sent)
		for _, r := range news {
			if err := line("result", r); err != nil {
				return nil
			}
		}
		sent += len(news)
		if complete {
			_ = line("run", s.view(run))
			return nil
		}
		select {
		case <-c.Request().Context().Done():
			return nil
		case <-changed:
		}
	}
}

func encode(v any) ([]byte, error) {
	var b bytes.Buffer
	encoder := json.NewEncoder(&b)
	encoder.SetEscapeHTML(false)
	err := encoder.Encode(v)
	return bytes.TrimRight(b.Bytes(), "\n"), err
}

func writeData(c echo.Context, v any) error {
	return writeJSON(c, http.StatusOK, map[string]any{"data": v})
}

func writeJSON(c echo.Context, status int, v any) error {
	body, err := encode(v)
	if err != nil {
		return err
	}
	if c.Response().Header().Get("Cache-Control") == "" {
		c.Response().Header().Set("Cache-Control", "no-store")
	}
	return c.Blob(status, "application/json; charset=utf-8", append(body, '\n'))
}

func (s *Service) writeError(err error, c echo.Context) {
	if c.Response().Committed || c.Request().Context().Err() != nil {
		return
	}
	var fromEcho *echo.HTTPError
	e := asError(err)
	if errors.As(err, &fromEcho) { // no such route, or the wrong method
		text := http.StatusText(fromEcho.Code)
		e = &Error{Status: fromEcho.Code, Code: strings.ReplaceAll(strings.ToLower(text), " ", "_"), Message: text}
	} else if e.Code == "internal" {
		s.logger.Error("Request failed", "path", c.Request().URL.Path, "error", err)
	}
	body := map[string]any{"code": e.Code, "message": e.Message}
	if e.RetryAfter > 0 {
		c.Response().Header().Set("Retry-After", strconv.Itoa(e.retrySeconds()))
		body["retryAfter"] = e.retrySeconds()
	}
	_ = writeJSON(c, e.Status, map[string]any{"error": body})
}

// clientAddress is who is asking. Visitors come through Cloudflare and the tunnel on this host, so
// CF-Connecting-IP, which Cloudflare always sets itself, is believed from this host only. Nothing
// else a visitor can send, such as X-Real-IP or X-Forwarded-For, counts.
func clientAddress(r *http.Request) netip.Addr {
	host, _, _ := net.SplitHostPort(r.RemoteAddr)
	addr, err := netip.ParseAddr(host)
	if err != nil {
		return netip.IPv6Unspecified()
	}
	if addr.Unmap().IsLoopback() {
		if visitor, err := netip.ParseAddr(r.Header.Get("CF-Connecting-IP")); err == nil {
			addr = visitor
		}
	}
	return addr.Unmap()
}

// ServerTimeouts bound how long one connection can hold on: a run takes at most maxQueue, its
// tests' spacing and workerTimeout.
func ServerTimeouts(server *http.Server) {
	server.ReadHeaderTimeout = 5 * time.Second
	server.ReadTimeout = 10 * time.Second
	server.WriteTimeout = 90 * time.Second
	server.IdleTimeout = 2 * time.Minute
	server.MaxHeaderBytes = 16 << 10
}
