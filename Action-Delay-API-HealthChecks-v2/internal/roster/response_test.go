package roster_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"action-delay-api-healthchecks/v2/internal/config"
	"action-delay-api-healthchecks/v2/internal/roster"
)

func strPtr(s string) *string                 { return &s }
func boolPtr(b bool) *bool                    { return &b }
func netPtr(n config.NetType) *config.NetType { return &n }

// TestResponse_MatchesCSharpWireFormat is the contract with Action-Delay-API-Core, which
// deserializes Locations straight into List<Location>. The fixture was captured verbatim
// from a running C# Action-Delay-Api-HealthChecks /internal/locations, so this pins the real
// shape rather than one we invented: PascalCase keys, numeric enums, nulls omitted but
// false and 0 written.
func TestResponse_MatchesCSharpWireFormat(t *testing.T) {
	at, err := time.Parse(time.RFC3339Nano, "2026-07-25T21:00:55.088539Z")
	require.NoError(t, err)

	response := roster.Response{
		GeneratedAtUtc:       at,
		Producer:             "PDX",
		CycleIntervalSeconds: 30,
		Status:               roster.StatusHealthy,
		TotalConfigured:      1,
		EnabledCount:         1,
		Locations: []roster.LocationEntry{{
			LeanLocation: roster.LeanLocation{
				Name:        "LIS",
				Disabled:    false,
				Compression: boolPtr(true),
			},
			Diagnostics: &roster.Diagnostics{
				Health:   roster.HealthOk,
				Policy:   string(config.PolicyAuto),
				SinceUtc: &at,
				IPv4:     &roster.FamilyDiagnostics{Up: true, WonBy: strPtr("tyler")},
				IPv6:     &roster.FamilyDiagnostics{Up: true, WonBy: strPtr("tyler")},
			},
		}},
	}

	encoded, err := json.Marshal(response)
	require.NoError(t, err)

	golden, err := os.ReadFile(filepath.Join("testdata", "roster_response.golden.json"))
	require.NoError(t, err)

	assert.JSONEq(t, string(golden), string(encoded))
}

func TestResponse_WritesFalseAndZeroButOmitsNulls(t *testing.T) {
	// The single most breakable thing in the port. C#'s WhenWritingNull omits null but keeps
	// false and 0; Go's omitempty would drop all three. If Disabled vanished when false,
	// Core would still read it as false - but if ConsecutiveFailures or Up vanished, the
	// diagnostics would silently lie.
	response := roster.Response{
		Status: roster.StatusHealthy,
		Locations: []roster.LocationEntry{{
			LeanLocation: roster.LeanLocation{Name: "LIS", Disabled: false},
			Diagnostics:  &roster.Diagnostics{Policy: "Auto", IPv4: &roster.FamilyDiagnostics{Up: false}},
		}},
	}

	encoded, err := json.Marshal(response)
	require.NoError(t, err)
	body := string(encoded)

	assert.Contains(t, body, `"Disabled":false`)
	assert.Contains(t, body, `"Up":false`)
	assert.Contains(t, body, `"ConsecutiveFailures":0`)
	assert.Contains(t, body, `"EnabledCount":0`)

	for _, key := range []string{"StatusReason", "NATSName", "URL", "DisplayName", "NetType",
		"DNSResolveOverride", "Compression", "ConfiguredNetType", "SinceUtc", "WonBy", "LastError", "IPv6"} {
		assert.NotContains(t, body, `"`+key+`"`, "%s is null and must be omitted", key)
	}
}

func TestResponse_NetTypeIsNumeric(t *testing.T) {
	// Core's NetType enum is Either=0, IPv4=1, IPv6=2. A string here would fail to bind.
	encoded, err := json.Marshal(roster.LocationEntry{
		LeanLocation: roster.LeanLocation{Name: "HKG", NetType: netPtr(config.NetIPv6)},
	})
	require.NoError(t, err)
	assert.JSONEq(t, `{"Name":"HKG","Disabled":false,"NetType":2}`, string(encoded))
}

func TestResponse_TimestampsAreUTCWithZSuffix(t *testing.T) {
	// C# DateTime parsing wants a Z, not a +00:00 offset.
	zone := time.FixedZone("UTC+2", 2*60*60)
	cfg := &config.Config{Roster: config.Roster{CheckIntervalSeconds: 30}, Locations: []config.Location{{Name: "LIS"}}}

	response := roster.BuildFromConfig(cfg, time.Date(2026, 7, 25, 23, 0, 0, 0, zone), roster.StatusHealthy, "")

	encoded, err := json.Marshal(response)
	require.NoError(t, err)
	assert.Contains(t, string(encoded), `"GeneratedAtUtc":"2026-07-25T21:00:00Z"`)
}

func TestBuildFromConfig_PassesEveryLocationThroughVerbatim(t *testing.T) {
	cfg := &config.Config{
		LocationName: "PDX",
		Roster:       config.Roster{CheckIntervalSeconds: 30},
		Locations: []config.Location{
			{Name: "LIS", Compression: boolPtr(true)},
			{Name: "CDG", Disabled: true},
			{Name: "HKG", NetType: netPtr(config.NetIPv4), NATSName: strPtr("HKG-2"), DisplayName: strPtr("Hong Kong")},
		},
	}

	response := roster.BuildFromConfig(cfg, time.Now(), roster.StatusBrokenOpen, "local NATS is down")

	assert.Equal(t, "PDX", response.Producer)
	assert.Equal(t, roster.StatusBrokenOpen, response.Status)
	require.NotNil(t, response.StatusReason)
	assert.Equal(t, "local NATS is down", *response.StatusReason)
	assert.Equal(t, 3, response.TotalConfigured)
	assert.Equal(t, 2, response.EnabledCount, "disabled locations are served but not counted as enabled")

	require.Len(t, response.Locations, 3)
	assert.True(t, response.Locations[1].Disabled, "config-disabled locations are still served")
	assert.Equal(t, config.NetIPv4, *response.Locations[2].NetType)
	assert.Equal(t, "HKG-2", *response.Locations[2].NATSName)
	assert.Equal(t, "Hong Kong", *response.Locations[2].DisplayName)

	for _, entry := range response.Locations {
		assert.Nil(t, entry.Diagnostics, "the configured roster carries no health diagnostics")
	}
}

func TestBuildFromRestoredState_AppliesPersistedVerdicts(t *testing.T) {
	// Without this, a restart would briefly re-admit locations we already know are dead.
	cfg := &config.Config{
		LocationName: "PDX",
		Roster:       config.Roster{CheckIntervalSeconds: 30},
		Locations: []config.Location{
			{Name: "LIS"},
			{Name: "AMS"},
			{Name: "CDG", Disabled: true},
			{Name: "SIN"},
		},
	}

	state := roster.NewState()
	state.Locations["lis"] = &roster.LocationState{Disabled: true}
	state.Locations["ams"] = &roster.LocationState{AdvertisedNetType: netPtr(config.NetIPv4)}
	// CDG is disabled in config; a stale "healthy" verdict must not resurrect it.
	state.Locations["cdg"] = &roster.LocationState{Disabled: false}

	response := roster.BuildFromRestoredState(cfg, state, time.Now())

	assert.Equal(t, roster.StatusDegraded, response.Status)
	require.NotNil(t, response.StatusReason)
	assert.Contains(t, *response.StatusReason, "first probe cycle has not run yet")

	assert.True(t, response.Locations[0].Disabled, "LIS stays out")
	assert.Equal(t, config.NetIPv4, *response.Locations[1].NetType, "AMS stays pinned")
	assert.True(t, response.Locations[2].Disabled, "config wins over a stale measurement")
	assert.False(t, response.Locations[3].Disabled, "SIN was never seen, so it stays as configured")

	assert.Equal(t, 4, response.TotalConfigured)
	assert.Equal(t, 2, response.EnabledCount)
}

func TestBuildFromConfig_EmptyReasonIsOmitted(t *testing.T) {
	cfg := &config.Config{Locations: []config.Location{{Name: "LIS"}}}
	response := roster.BuildFromConfig(cfg, time.Now(), roster.StatusHealthy, "")
	assert.Nil(t, response.StatusReason)
}
