package roster_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"action-delay-api-healthchecks/v2/internal/config"
	"action-delay-api-healthchecks/v2/internal/roster"
)

// fullResponse is a rich roster covering every per-location field plus diagnostics, so the
// lean derivation is exercised against something realistic rather than a bare name.
func fullResponse(t *testing.T) *roster.Response {
	t.Helper()
	at, err := time.Parse(time.RFC3339Nano, "2026-07-25T21:00:55.088539Z")
	require.NoError(t, err)

	diagnostics := func() *roster.Diagnostics {
		return &roster.Diagnostics{
			Policy:   string(config.PolicyAuto),
			SinceUtc: &at,
			IPv4:     &roster.FamilyDiagnostics{Up: true, WonBy: strPtr("firebase")},
			IPv6:     &roster.FamilyDiagnostics{Up: false, ConsecutiveFailures: 5, LastError: strPtr("tyler: timeout")},
		}
	}

	return &roster.Response{
		GeneratedAtUtc:       at,
		Producer:             "PDX",
		CycleIntervalSeconds: 30,
		Status:               roster.StatusDegraded,
		StatusReason:         strPtr("1 location(s) removed, 0 pinned to a single family."),
		TotalConfigured:      5,
		EnabledCount:         4,
		Locations: []roster.LocationEntry{
			{LeanLocation: roster.LeanLocation{
				Name: "PDX", Compression: boolPtr(true), URL: strPtr("https://192.0.2.10:7844"),
			}, Diagnostics: diagnostics()},
			{LeanLocation: roster.LeanLocation{Name: "HKG", NetType: netPtr(config.NetIPv4)}, Diagnostics: diagnostics()},
			{LeanLocation: roster.LeanLocation{Name: "AMS", NetType: netPtr(config.NetIPv6)}, Diagnostics: diagnostics()},
			{LeanLocation: roster.LeanLocation{
				Name: "SIN", NATSName: strPtr("SIN-2"), DisplayName: strPtr("Singapore"),
				DNSResolveOverride: strPtr("1.2.3.4"),
			}, Diagnostics: diagnostics()},
			{LeanLocation: roster.LeanLocation{Name: "LIM", Disabled: true}, Diagnostics: diagnostics()},
		},
	}
}

// TestLean_MatchesTheOldConfigShape is the contract with consumers. Each entry must look like a
// Base.Locations entry from the old appsettings.json, so Core binds it straight into
// List<Location> with no mapping.
func TestLean_MatchesTheOldConfigShape(t *testing.T) {
	encoded, err := json.Marshal(fullResponse(t).Lean(false))
	require.NoError(t, err)

	golden, err := os.ReadFile(filepath.Join("testdata", "lean_response.golden.json"))
	require.NoError(t, err)

	assert.JSONEq(t, string(golden), string(encoded))
}

func TestLean_CarriesNoDiagnosticsAnywhere(t *testing.T) {
	encoded, err := json.Marshal(fullResponse(t).Lean(false))
	require.NoError(t, err)
	body := string(encoded)

	// The debug-only fields, and the host-level envelope nothing consumes.
	for _, key := range []string{"Diagnostics", "Policy", "SinceUtc", "ConsecutiveFailures", "WonBy",
		"LastError", "Up", "Producer", "CycleIntervalSeconds", "StatusReason", "TotalConfigured", "EnabledCount"} {
		assert.NotContains(t, body, `"`+key+`"`, "%s has no consumer and does not belong in the lean view", key)
	}
}

func TestLean_KeepsEveryFieldAConsumerActuallyUses(t *testing.T) {
	// All eight are read by Core: NATSName builds the NATS subject, URL feeds the HTTP
	// transport, DNSResolveOverride and Compression ride on every probe request, DisplayName
	// labels logs. Dropping any of them silently changes behaviour at the edge.
	//
	// URL is the one that has to be asked for; the rest are unconditional.
	full := &roster.Response{Locations: []roster.LocationEntry{{LeanLocation: roster.LeanLocation{
		Name: "SIN", NATSName: strPtr("SIN-2"), URL: strPtr("https://sin.example:7844"),
		DisplayName: strPtr("Singapore"), Disabled: true, NetType: netPtr(config.NetIPv6),
		DNSResolveOverride: strPtr("1.2.3.4"), Compression: boolPtr(true),
	}}}}

	encoded, err := json.Marshal(full.Lean(true))
	require.NoError(t, err)

	for _, key := range []string{"Name", "NATSName", "URL", "DisplayName", "Disabled",
		"NetType", "DNSResolveOverride", "Compression"} {
		assert.Contains(t, string(encoded), `"`+key+`"`)
	}
}

func TestLean_DisabledLocationsAreStillServed(t *testing.T) {
	// ColoDataUpdateService runs a second pass over exactly these to set LocationData.Enabled
	// = false in Postgres. Filtering them out would leave dead locations showing as live.
	lean := fullResponse(t).Lean(false)

	var lim *roster.LeanLocation
	for i := range lean.Locations {
		if lean.Locations[i].Name == "LIM" {
			lim = &lean.Locations[i]
		}
	}
	require.NotNil(t, lim, "a location removed by health must still appear")
	assert.True(t, lim.Disabled)
}

func TestLean_WritesDisabledFalseRatherThanOmittingIt(t *testing.T) {
	// Core binds Disabled as a non-nullable bool, so an omitted key reads as "enabled". That
	// happens to be the right answer here, but relying on it would make the contract implicit.
	encoded, err := json.Marshal((&roster.Response{
		Locations: []roster.LocationEntry{{LeanLocation: roster.LeanLocation{Name: "PDX"}}},
	}).Lean(false))
	require.NoError(t, err)

	assert.Contains(t, string(encoded), `"Disabled":false`)
}

func TestLean_NetTypeIsNumeric(t *testing.T) {
	// Core registers no JsonStringEnumConverter, so a string would throw and drop the whole
	// fetch into the fallback chain.
	encoded, err := json.Marshal((&roster.Response{
		Locations: []roster.LocationEntry{{LeanLocation: roster.LeanLocation{
			Name: "AMS", NetType: netPtr(config.NetIPv6),
		}}},
	}).Lean(false))
	require.NoError(t, err)

	assert.Contains(t, string(encoded), `"NetType":2`)
	assert.NotContains(t, string(encoded), `"IPv6"`)
}

func TestLean_AlwaysEmitsGeneratedAtUtc(t *testing.T) {
	// The landmine: a consumer reading this as a zero value computes an age of ~2000 years,
	// decides the producer is wedged, and silently pins itself to its own static config.
	cfg := &config.Config{Roster: config.Roster{CheckIntervalSeconds: 30}, Locations: []config.Location{{Name: "LIS"}}}

	for name, response := range map[string]*roster.Response{
		"from config":  roster.BuildFromConfig(cfg, time.Now(), roster.StatusWarming, "warming"),
		"empty roster": {GeneratedAtUtc: time.Now().UTC(), Status: roster.StatusHealthy},
	} {
		t.Run(name, func(t *testing.T) {
			encoded, err := json.Marshal(response.Lean(false))
			require.NoError(t, err)
			assert.Contains(t, string(encoded), `"GeneratedAtUtc"`)
			assert.NotContains(t, string(encoded), `"GeneratedAtUtc":"0001-01-01`)
		})
	}
}

func TestLean_LocationsIsAnArrayNotNull(t *testing.T) {
	// Core treats a null or empty Locations as a failed fetch and falls back, so an empty
	// roster must still marshal as [].
	encoded, err := json.Marshal((&roster.Response{Status: roster.StatusHealthy}).Lean(false))
	require.NoError(t, err)
	assert.Contains(t, string(encoded), `"Locations":[]`)
}

func TestLean_IsSubstantiallySmallerThanTheDebugView(t *testing.T) {
	// The whole point of the split. Diagnostics dominate the payload.
	full := fullResponse(t)

	fullEncoded, err := json.Marshal(full)
	require.NoError(t, err)
	leanEncoded, err := json.Marshal(full.Lean(false))
	require.NoError(t, err)

	assert.Less(t, len(leanEncoded)*4, len(fullEncoded),
		"lean %d bytes vs full %d bytes", len(leanEncoded), len(fullEncoded))
}

func TestStore_ServesBothViewsFromTheSameGeneration(t *testing.T) {
	// One atomic pointer holds both, so the two endpoints can never disagree about which
	// cycle they are reporting.
	first := fullResponse(t)
	store := roster.NewStore(first)

	assert.Same(t, first, store.Current())
	assert.Equal(t, first.GeneratedAtUtc, store.Lean(false).GeneratedAtUtc)
	assert.Len(t, store.Lean(false).Locations, len(first.Locations))

	next := &roster.Response{
		GeneratedAtUtc: time.Now().UTC(), Status: roster.StatusHealthy,
		Locations: []roster.LocationEntry{{LeanLocation: roster.LeanLocation{Name: "CDG"}}},
	}
	store.Publish(next)

	assert.Same(t, next, store.Current())
	require.Len(t, store.Lean(false).Locations, 1)
	assert.Equal(t, "CDG", store.Lean(false).Locations[0].Name)
	assert.Equal(t, next.GeneratedAtUtc, store.Lean(false).GeneratedAtUtc)
}

func TestLean_DoesNotAliasTheFullResponse(t *testing.T) {
	// The full response is published and read concurrently by the debug endpoint; the lean
	// slice must be its own backing array.
	full := fullResponse(t)
	lean := full.Lean(false)

	lean.Locations[0].Name = "MUTATED"

	assert.Equal(t, "PDX", full.Locations[0].Name)
	assert.False(t, strings.Contains(full.Locations[0].Name, "MUTATED"))
}

func TestLean_WithholdsTheTransportURLByDefault(t *testing.T) {
	// Only a consumer on the HTTP transport can act on it, and the endpoint has no auth, so
	// internal hostnames are not handed out unasked.
	encoded, err := json.Marshal(fullResponse(t).Lean(false))
	require.NoError(t, err)

	assert.NotContains(t, string(encoded), `"URL"`)
	assert.NotContains(t, string(encoded), "192.0.2.10")
}

func TestLean_IncludesTheTransportURLWhenAsked(t *testing.T) {
	encoded, err := json.Marshal(fullResponse(t).Lean(true))
	require.NoError(t, err)

	assert.Contains(t, string(encoded), `"URL":"https://192.0.2.10:7844"`)

	// Only the locations that actually have one; the rest stay omitted rather than null.
	assert.Equal(t, 1, strings.Count(string(encoded), `"URL"`))
}

func TestLean_URLInclusionChangesNothingElse(t *testing.T) {
	full := fullResponse(t)

	withURL, err := json.Marshal(full.Lean(true))
	require.NoError(t, err)
	withoutURL, err := json.Marshal(full.Lean(false))
	require.NoError(t, err)

	var a, b map[string]any
	require.NoError(t, json.Unmarshal(withURL, &a))
	require.NoError(t, json.Unmarshal(withoutURL, &b))

	assert.Equal(t, a["GeneratedAtUtc"], b["GeneratedAtUtc"])
	assert.Equal(t, a["Status"], b["Status"])
	assert.Len(t, a["Locations"], len(b["Locations"].([]any)))
}

func TestStore_ServesBothURLVariantsFromOneGeneration(t *testing.T) {
	store := roster.NewStore(fullResponse(t))

	lean, leanURL := store.Lean(false), store.Lean(true)

	assert.Equal(t, lean.GeneratedAtUtc, leanURL.GeneratedAtUtc)
	require.Len(t, leanURL.Locations, len(lean.Locations))
	assert.Nil(t, lean.Locations[0].URL)
	require.NotNil(t, leanURL.Locations[0].URL)
	assert.Equal(t, "https://192.0.2.10:7844", *leanURL.Locations[0].URL)
}
