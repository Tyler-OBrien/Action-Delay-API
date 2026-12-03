package server_test

import (
	"encoding/json"
	"io"
	"log/slog"
	"net"
	"net/http"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"action-delay-api-healthchecks/v2/internal/config"
	"action-delay-api-healthchecks/v2/internal/roster"
	"action-delay-api-healthchecks/v2/internal/server"
)

var discardLog = slog.New(slog.NewTextHandler(io.Discard, nil))

func boolPtr(b bool) *bool    { return &b }
func strPtr(s string) *string { return &s }

// start brings up the real server on an ephemeral loopback port and returns its base URL.
func start(t *testing.T, store *roster.Store) string {
	t.Helper()

	// Port 0 lets the kernel pick, so parallel test runs cannot collide on 5199.
	cfg := &config.Roster{ListenAddress: "127.0.0.1", ListenPort: 0}
	httpServer, listener, err := server.New(store, cfg, discardLog)
	require.NoError(t, err)

	go func() { _ = httpServer.Serve(listener) }()
	t.Cleanup(func() { _ = httpServer.Close() })

	return "http://" + listener.Addr().String()
}

func healthyStore() *roster.Store {
	return roster.NewStore(&roster.Response{
		GeneratedAtUtc:       time.Date(2026, 7, 25, 21, 0, 0, 0, time.UTC),
		Producer:             "PDX",
		CycleIntervalSeconds: 30,
		Status:               roster.StatusHealthy,
		TotalConfigured:      1,
		EnabledCount:         1,
		Locations: []roster.LocationEntry{{
			LeanLocation: roster.LeanLocation{
				Name: "LIS", Disabled: false, Compression: boolPtr(true),
				URL: strPtr("https://lis-collector:7844"),
			},
			Diagnostics: &roster.Diagnostics{Policy: "Auto"},
		}},
	})
}

func TestLocations_ServesTheCurrentRoster(t *testing.T) {
	base := start(t, healthyStore())

	response, err := http.Get(base + "/internal/locations")
	require.NoError(t, err)
	defer response.Body.Close()

	assert.Equal(t, http.StatusOK, response.StatusCode)
	assert.Equal(t, "no-store", response.Header.Get("Cache-Control"),
		"a cached roster would outlive the health decision that produced it")
	assert.Contains(t, response.Header.Get("Content-Type"), "application/json")

	body, err := io.ReadAll(response.Body)
	require.NoError(t, err)

	// Assert on raw JSON, not a decoded struct: the casing and omission rules are the
	// contract with Action-Delay-API-Core, and a round-trip through our own types would
	// hide a break in exactly those rules.
	assert.Contains(t, string(body), `"Name":"LIS"`)
	assert.Contains(t, string(body), `"Disabled":false`)
	assert.Contains(t, string(body), `"Producer":"PDX"`)
	assert.NotContains(t, string(body), `"StatusReason"`)
}

func TestLocations_ReflectsARepublishedRoster(t *testing.T) {
	store := healthyStore()
	base := start(t, store)

	store.Publish(&roster.Response{Status: roster.StatusDegraded, Locations: []roster.LocationEntry{
		{LeanLocation: roster.LeanLocation{Name: "CDG"}},
	}})

	response, err := http.Get(base + "/internal/locations")
	require.NoError(t, err)
	defer response.Body.Close()

	body, err := io.ReadAll(response.Body)
	require.NoError(t, err)
	assert.Contains(t, string(body), `"Name":"CDG"`)
	assert.NotContains(t, string(body), "LIS")
}

func TestLocations_LeanRouteIsTheConsumerShape(t *testing.T) {
	base := start(t, healthyStore())

	response, err := http.Get(base + "/locations")
	require.NoError(t, err)
	defer response.Body.Close()

	assert.Equal(t, http.StatusOK, response.StatusCode)
	assert.Equal(t, "no-store", response.Header.Get("Cache-Control"))

	body, err := io.ReadAll(response.Body)
	require.NoError(t, err)

	// Raw JSON again: the casing and omission rules are the contract, and decoding through
	// our own types would hide a break in exactly those rules.
	assert.Contains(t, string(body), `"Name":"LIS"`)
	assert.Contains(t, string(body), `"Disabled":false`)
	assert.Contains(t, string(body), `"GeneratedAtUtc"`)
	assert.Contains(t, string(body), `"Status":"Healthy"`)

	// Everything the debug view carries and no consumer reads.
	for _, key := range []string{"Diagnostics", "Producer", "CycleIntervalSeconds",
		"TotalConfigured", "EnabledCount"} {
		assert.NotContains(t, string(body), `"`+key+`"`)
	}
}

func TestLocations_DebugRouteStillCarriesDiagnostics(t *testing.T) {
	// The split only works if the rich view is genuinely untouched.
	base := start(t, healthyStore())

	response, err := http.Get(base + "/internal/locations")
	require.NoError(t, err)
	defer response.Body.Close()

	body, err := io.ReadAll(response.Body)
	require.NoError(t, err)

	assert.Contains(t, string(body), `"Diagnostics"`)
	assert.Contains(t, string(body), `"Producer":"PDX"`)
	assert.Contains(t, string(body), `"EnabledCount"`)
}

func TestLocations_BothRoutesReportTheSameGeneration(t *testing.T) {
	store := healthyStore()
	base := start(t, store)

	store.Publish(&roster.Response{
		GeneratedAtUtc: time.Date(2030, 1, 2, 3, 4, 5, 0, time.UTC),
		Status:         roster.StatusDegraded,
		Locations:      []roster.LocationEntry{{LeanLocation: roster.LeanLocation{Name: "CDG"}}},
	})

	var lean, full struct {
		GeneratedAtUtc time.Time
		Status         string
	}
	for path, into := range map[string]any{"/locations": &lean, "/internal/locations": &full} {
		response, err := http.Get(base + path)
		require.NoError(t, err)
		require.NoError(t, json.NewDecoder(response.Body).Decode(into))
		response.Body.Close()
	}

	assert.Equal(t, full.GeneratedAtUtc, lean.GeneratedAtUtc)
	assert.Equal(t, full.Status, lean.Status)
}

func TestLocations_TransportURLIsOptIn(t *testing.T) {
	// Withheld by default: only a consumer on the HTTP transport can use it, and this
	// endpoint has no authentication.
	base := start(t, healthyStore())

	tests := []struct {
		name  string
		query string
		want  bool
	}{
		{"no param", "", false},
		{"asked for", "?include=url", true},
		{"case insensitive", "?include=URL", true},
		{"among others", "?include=other,url", true},
		// Percent-encoded, as any real client would send it; TrimSpace is what handles it.
		{"with an encoded space", "?include=other,%20url", true},
		{"repeated param", "?include=other&include=url", true},
		{"unknown value is ignored, not rejected", "?include=nonsense", false},
		{"empty value", "?include=", false},
		{"a different field", "?include=diagnostics", false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			response, err := http.Get(base + "/locations" + tt.query)
			require.NoError(t, err)
			defer response.Body.Close()

			assert.Equal(t, http.StatusOK, response.StatusCode, "an unknown include must not 400")

			body, err := io.ReadAll(response.Body)
			require.NoError(t, err)

			if tt.want {
				assert.Contains(t, string(body), `"URL":"https://lis-collector:7844"`)
			} else {
				assert.NotContains(t, string(body), `"URL"`)
				assert.NotContains(t, string(body), "lis-collector")
			}
			// The rest of the roster is unaffected either way.
			assert.Contains(t, string(body), `"Name":"LIS"`)
		})
	}
}

func TestLocations_DebugRouteAlwaysHasTheTransportURL(t *testing.T) {
	// The debug view shows everything; no opt-in needed.
	base := start(t, healthyStore())

	response, err := http.Get(base + "/internal/locations")
	require.NoError(t, err)
	defer response.Body.Close()

	body, err := io.ReadAll(response.Body)
	require.NoError(t, err)
	assert.Contains(t, string(body), `"URL":"https://lis-collector:7844"`)
}

func TestHealth_StatusMapsToTheRightCode(t *testing.T) {
	tests := []struct {
		status   string
		wantCode int
	}{
		// Degraded still means we measured the fleet, so it is safe to consume.
		{roster.StatusHealthy, http.StatusOK},
		{roster.StatusDegraded, http.StatusOK},
		// These two mean we are serving config rather than measurements.
		{roster.StatusBrokenOpen, http.StatusServiceUnavailable},
		{roster.StatusWarming, http.StatusServiceUnavailable},
	}

	for _, tt := range tests {
		t.Run(tt.status, func(t *testing.T) {
			base := start(t, roster.NewStore(&roster.Response{Status: tt.status, EnabledCount: 2, TotalConfigured: 3}))

			response, err := http.Get(base + "/internal/health")
			require.NoError(t, err)
			defer response.Body.Close()

			assert.Equal(t, tt.wantCode, response.StatusCode)

			var body struct {
				Status          string
				EnabledCount    int
				TotalConfigured int
			}
			require.NoError(t, json.NewDecoder(response.Body).Decode(&body))
			assert.Equal(t, tt.status, body.Status)
			assert.Equal(t, 2, body.EnabledCount)
			assert.Equal(t, 3, body.TotalConfigured)
		})
	}
}

func TestHealth_CarriesTheReasonWhenThereIsOne(t *testing.T) {
	reason := "the local NATS connection is not open"
	base := start(t, roster.NewStore(&roster.Response{Status: roster.StatusBrokenOpen, StatusReason: &reason}))

	response, err := http.Get(base + "/internal/health")
	require.NoError(t, err)
	defer response.Body.Close()

	body, err := io.ReadAll(response.Body)
	require.NoError(t, err)
	assert.Contains(t, string(body), reason)
}

func TestServer_BindsOnlyToLoopback(t *testing.T) {
	// The endpoint has no authentication, so the bind address is the entire access control.
	cfg := &config.Roster{ListenAddress: "127.0.0.1", ListenPort: 0}
	httpServer, listener, err := server.New(healthyStore(), cfg, discardLog)
	require.NoError(t, err)
	t.Cleanup(func() { _ = httpServer.Close() })

	address := listener.Addr().(*net.TCPAddr)
	assert.True(t, address.IP.IsLoopback(), "bound to %s, which is reachable off-host", address)
}

func TestServer_UnknownRoutesAre404(t *testing.T) {
	base := start(t, healthyStore())

	response, err := http.Get(base + "/internal/anything-else")
	require.NoError(t, err)
	defer response.Body.Close()

	assert.Equal(t, http.StatusNotFound, response.StatusCode)
}
