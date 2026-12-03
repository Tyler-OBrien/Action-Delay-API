// Package server exposes the roster over loopback HTTP.
package server

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"net"
	"net/http"
	"strings"
	"time"

	"action-delay-api-healthchecks/v2/internal/config"
	"action-delay-api-healthchecks/v2/internal/roster"
)

// New builds the HTTP server and its listener.
//
// There is no authentication on these routes: the loopback bind is the entire access
// control. Unlike Kestrel, net.Listen is exclusive - nothing can widen the bind behind our
// back - but a misconfigured address still would, so we say so loudly.
func New(store *roster.Store, cfg *config.Roster, log *slog.Logger) (*http.Server, net.Listener, error) {
	mux := http.NewServeMux()

	// The consumer API. Shaped like the old Base.Locations config so Core deserializes it
	// with no mapping layer, and without the diagnostics that make up most of the bytes.
	mux.HandleFunc("GET /locations", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, http.StatusOK, store.Lean(wantsURL(r)), log)
	})

	// The same roster plus what we measured to arrive at it - for humans, not consumers.
	mux.HandleFunc("GET /internal/locations", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-store")
		writeJSON(w, http.StatusOK, store.Current(), log)
	})
	mux.HandleFunc("GET /internal/health", func(w http.ResponseWriter, r *http.Request) {
		current := store.Current()

		// Warming and BrokenOpen both mean "serving the configured roster, not a measured
		// one". That is safe to consume but should not read as healthy to a supervisor.
		status := http.StatusOK
		if current.Status != roster.StatusHealthy && current.Status != roster.StatusDegraded {
			status = http.StatusServiceUnavailable
		}

		writeJSON(w, status, struct {
			Status          string    `json:"Status"`
			StatusReason    *string   `json:"StatusReason,omitempty"`
			GeneratedAtUtc  time.Time `json:"GeneratedAtUtc"`
			EnabledCount    int       `json:"EnabledCount"`
			TotalConfigured int       `json:"TotalConfigured"`
		}{
			Status:          current.Status,
			StatusReason:    current.StatusReason,
			GeneratedAtUtc:  current.GeneratedAtUtc,
			EnabledCount:    current.EnabledCount,
			TotalConfigured: current.TotalConfigured,
		}, log)
	})

	address := cfg.ListenAddr()
	listener, err := net.Listen("tcp", address)
	if err != nil {
		return nil, nil, fmt.Errorf("listen on %s: %w", address, err)
	}

	if host, _, splitErr := net.SplitHostPort(address); splitErr == nil {
		if ip := net.ParseIP(host); ip == nil || !ip.IsLoopback() {
			log.Warn("roster endpoint is not bound to loopback and has no authentication",
				"address", address)
		}
	}
	log.Info("roster endpoint listening", "address", address)

	return &http.Server{
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
	}, listener, nil
}

// wantsURL reports whether the caller opted into the per-location transport URL.
//
// Parsed as a comma-separated list so a future opt-in field needs no new parameter, and
// unknown values are ignored rather than rejected - a consumer asking for something we do not
// serve should still get the roster.
func wantsURL(r *http.Request) bool {
	for _, value := range r.URL.Query()["include"] {
		for _, item := range strings.Split(value, ",") {
			if strings.EqualFold(strings.TrimSpace(item), "url") {
				return true
			}
		}
	}
	return false
}

func writeJSON(w http.ResponseWriter, status int, body any, log *slog.Logger) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(body); err != nil {
		log.Error("failed to write response", "err", err)
	}
}
