package pagesbanned

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"runtime/debug"
	"strings"
	"time"
)

// The answers a caller can get. The frontend shows them as they are, so they are the .NET texts.
const (
	MsgEmpty      = "Hostname must not be empty"
	MsgInvalid    = "Not a valid hostname, is it a fully qualified domain of a valid TLD (Per Public Suffix List)? For example: cookies.cloudflare.com"
	MsgSuffixBan  = "Please use this tool on your own domains (Not on Cloudflare PSL TLDs, ex not on the pages.dev, but on the Custom Domain you added)."
	MsgHardBan    = "Please use this tool on your own domains."
	MsgSoftBan    = "Domain cannot be checked by this tool."
	MsgNotBlocked = "Hostname not banned or blocked. Check for other then potential CAA records or blocked /.well-known/acme-challenge/<TOKEN>"
	MsgTimedOut   = "Timed Out Waiting. Is there an active Cloudflare Issue?"
)

// noFallbackOrigin is the verification error every hostname gets in the test zone, which has no
// fallback origin on purpose. Seeing only this one means Cloudflare accepted the hostname.
const noFallbackOrigin = "zone does not have a fallback origin set."

const routePath = "/v1/customhostnames"

// HostnameAPI is what the check needs from Cloudflare.
type HostnameAPI interface {
	Create(ctx context.Context, hostname string) (*CustomHostname, error)
	Get(ctx context.Context, id string) (*CustomHostname, error)
	Delete(ctx context.Context, id string) error
}

// Server answers POST /v1/CustomHostnames.
type Server struct {
	Logger *slog.Logger
	Bans   *Bans
	API    HostnameAPI

	// A check has a budget of PollBudget. Reading the hostname back costs 1 and is followed by
	// PollDelay; a read that fails costs FailedPollCost and is followed by FailedPollDelay.
	PollBudget      int
	PollDelay       time.Duration
	FailedPollCost  int
	FailedPollDelay time.Duration
	// DeleteTimeout bounds the removal of the test hostname, which runs even if the caller left.
	DeleteTimeout time.Duration
}

// NewServer returns a Server with the .NET service's timings: up to 60 reads half a second apart.
func NewServer(logger *slog.Logger, bans *Bans, api HostnameAPI) *Server {
	return &Server{
		Logger: logger, Bans: bans, API: api,
		PollBudget: 60, PollDelay: 500 * time.Millisecond,
		FailedPollCost: 11, FailedPollDelay: time.Second,
		DeleteTimeout: 30 * time.Second,
	}
}

type errorBody struct {
	Code    int    `json:"code"`
	Message string `json:"Message"`
	Type    string `json:"type"`
	Details any    `json:"details,omitempty"`
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	var out bytes.Buffer
	encoder := json.NewEncoder(&out)
	encoder.SetEscapeHTML(false) // "<TOKEN>" goes out as written, as ASP.NET sent it
	_ = encoder.Encode(body)
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_, _ = w.Write(bytes.TrimSuffix(out.Bytes(), []byte("\n")))
}

func writeData(w http.ResponseWriter, message string) {
	writeJSON(w, http.StatusOK, map[string]string{"data": message})
}

func writeError(w http.ResponseWriter, status, code int, message, kind string) {
	writeJSON(w, status, map[string]errorBody{"error": {Code: code, Message: message, Type: kind}})
}

func writeInvalid(w http.ResponseWriter, field, problem string) {
	writeJSON(w, http.StatusBadRequest, map[string]errorBody{"error": {
		Code:    http.StatusBadRequest,
		Message: "One or more validation errors occurred, Missing: 1 Items, Errors: " + problem,
		Type:    "resource_missing",
		Details: map[string]any{"value": map[string][]string{field: {problem}}, "statusCode": http.StatusBadRequest},
	}})
}

// ServeHTTP routes the one path. The path matches without regard to case or a trailing slash, as
// it did in ASP.NET.
func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	defer func() {
		if recovered := recover(); recovered != nil {
			s.Logger.Error("Unexpected error", "panic", fmt.Sprint(recovered), "stack", string(debug.Stack()))
			writeError(w, http.StatusInternalServerError, http.StatusInternalServerError, "Internal Server Error", "internal_error")
		}
	}()
	if strings.ToLower(strings.TrimSuffix(r.URL.Path, "/")) != routePath {
		writeError(w, http.StatusNotFound, http.StatusNotFound,
			fmt.Sprintf("Path not found: (%s: %s)", r.Method, r.URL.Path), "path_not_found")
		return
	}
	if r.Method != http.MethodPost {
		w.Header().Set("Allow", http.MethodPost)
		writeError(w, http.StatusMethodNotAllowed, http.StatusMethodNotAllowed,
			fmt.Sprintf("Method not allowed: (%s: %s)", r.Method, r.URL.Path), "method_not_allowed")
		return
	}
	mediaType, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type"))
	if mediaType != "application/json" && !strings.HasSuffix(mediaType, "+json") {
		writeError(w, http.StatusUnsupportedMediaType, http.StatusUnsupportedMediaType,
			"Unsupported Media Type, send application/json", "unsupported_media_type")
		return
	}
	raw, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<10))
	if err != nil {
		writeInvalid(w, "", "The request body could not be read: "+err.Error())
		return
	}
	if len(strings.TrimSpace(string(raw))) == 0 {
		writeInvalid(w, "", "A non-empty request body is required.")
		return
	}
	var request struct {
		Hostname *string `json:"Hostname"`
	}
	if err := json.Unmarshal(raw, &request); err != nil {
		writeInvalid(w, "$", "The JSON could not be read: "+err.Error())
		return
	}
	if request.Hostname == nil {
		writeInvalid(w, "Hostname", "The Hostname field is required.")
		return
	}
	s.check(r.Context(), w, *request.Hostname)
}

func (s *Server) check(ctx context.Context, w http.ResponseWriter, input string) {
	if strings.TrimSpace(input) == "" {
		writeData(w, MsgEmpty)
		return
	}
	host, err := HostOf(input)
	if err != nil {
		writeData(w, "Could Not Parse Input: "+err.Error())
		return
	}
	domain, err := ParseDomain(host)
	if err != nil {
		writeData(w, MsgInvalid)
		return
	}
	switch {
	case SuffixBanned(domain.Suffix):
		writeData(w, MsgSuffixBan)
		return
	case Hard(domain.Registrable):
		writeData(w, MsgHardBan)
		return
	case s.Bans.Soft(domain.Registrable):
		writeData(w, MsgSoftBan)
		return
	}
	hostname := domain.Hostname
	s.Logger.Info(fmt.Sprintf("Parsed TLD: %s, domain: %s, subdomain: %s", domain.Suffix, domain.Registrable, domain.Subdomain))

	created, err := s.API.Create(ctx, hostname)
	if err != nil {
		s.Logger.Info(fmt.Sprintf("Tested: %s. Server Error trying to create: %s.", hostname, err))
		// HTTP 200 with an error body, as the .NET service answered.
		writeError(w, http.StatusOK, http.StatusInternalServerError, "Server Error: "+err.Error(), "Internal_Error")
		return
	}
	// Remove the test hostname whatever happens, including the caller hanging up: the .NET
	// service reused the request's cancelled token here and left the hostname in the zone.
	defer func() {
		deleteCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), s.DeleteTimeout)
		defer cancel()
		if err := s.API.Delete(deleteCtx, created.ID); err != nil {
			s.Logger.Warn("Could not delete the test custom hostname, it is still in the zone",
				"hostname", hostname, "id", created.ID, "error", err.Error())
		}
	}()

	for spent := 0; spent < s.PollBudget; {
		current, err := s.API.Get(ctx, created.ID)
		if ctx.Err() != nil {
			s.Logger.Info(fmt.Sprintf("Tested: %s, caller went away.", hostname))
			return
		}
		if err != nil {
			s.Logger.Info(fmt.Sprintf("Tested: %s. Could not read it back: %s.", hostname, err))
			spent += s.FailedPollCost
			if !sleep(ctx, s.FailedPollDelay) {
				return
			}
			continue
		}
		if len(current.VerificationErrors) > 0 {
			var real []string
			for _, verificationError := range current.VerificationErrors {
				if !strings.EqualFold(verificationError, noFallbackOrigin) {
					real = append(real, verificationError)
				}
			}
			if len(real) == 0 {
				s.Logger.Info(fmt.Sprintf("Tested: %s. OK.", hostname))
				writeData(w, MsgNotBlocked)
				return
			}
			answer := strings.Join(real, " | ")
			s.Logger.Info(fmt.Sprintf("Tested: %s. Got back: %s", hostname, answer))
			writeData(w, answer)
			return
		}
		spent++
		if !sleep(ctx, s.PollDelay) {
			return
		}
	}
	s.Logger.Info(fmt.Sprintf("Tested: %s, timed out.", hostname))
	writeData(w, MsgTimedOut)
}

// sleep waits for d and reports false if ctx ended first.
func sleep(ctx context.Context, d time.Duration) bool {
	timer := time.NewTimer(d)
	defer timer.Stop()
	select {
	case <-ctx.Done():
		return false
	case <-timer.C:
		return true
	}
}

// ListenAddr turns a Kestrel endpoint URL ("http://127.0.0.1:7583") into a listen address.
func ListenAddr(kestrelURL string) (string, error) {
	rest, found := strings.CutPrefix(strings.TrimSpace(kestrelURL), "http://")
	if !found {
		return "", errors.New("Kestrel endpoint must start with http://: " + kestrelURL)
	}
	rest = strings.TrimSuffix(rest, "/")
	host, port, found := strings.Cut(rest, ":")
	if !found || port == "" {
		return "", errors.New("Kestrel endpoint has no port: " + kestrelURL)
	}
	if host == "*" || host == "+" {
		host = ""
	}
	return host + ":" + port, nil
}
