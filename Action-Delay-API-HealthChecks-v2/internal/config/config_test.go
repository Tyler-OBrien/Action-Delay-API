package config_test

import (
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"action-delay-api-healthchecks/v2/internal/config"
)

// Deliberately omits nats.url so the default is what gets exercised.
const minimalYAML = `
location_name: PDX
roster:
  probe_targets:
    - name: tyler
      v4_url: https://v4.tyler.ms/
      v6_url: https://v6.tyler.ms/
locations:
  - name: LIS
`

// writeConfig drops a config.yaml into an isolated cwd so Load() picks it up.
func writeConfig(t *testing.T, body string) {
	t.Helper()
	dir := t.TempDir()
	require.NoError(t, os.WriteFile(filepath.Join(dir, "config.yaml"), []byte(body), 0o600))
	t.Chdir(dir)
}

func TestLoad_AppliesDefaults(t *testing.T) {
	writeConfig(t, minimalYAML)

	cfg, err := config.Load()
	require.NoError(t, err)

	assert.Equal(t, "127.0.0.1", cfg.Roster.ListenAddress)
	assert.Equal(t, 5199, cfg.Roster.ListenPort)
	assert.Equal(t, 30, cfg.Roster.CheckIntervalSeconds)
	assert.Equal(t, 8000, cfg.Roster.ProbeTimeoutMs)
	assert.Equal(t, 4, cfg.Roster.FailuresToDisable)
	assert.Equal(t, 6, cfg.Roster.SuccessesToEnable)
	assert.InDelta(t, 0.80, cfg.Roster.BreakOpenFraction, 0.0001)
	assert.Equal(t, 60, cfg.Roster.StateMaxAgeMinutes)
	assert.Equal(t, 60, cfg.Roster.EscalateAfterMinutes)
	assert.True(t, cfg.NATS.Compression, "compression defaults on")
	// Every machine runs its own NATS; loopback is the right default for a per-host service.
	assert.Equal(t, "nats://127.0.0.1:4222", cfg.NATS.URL)
	assert.Equal(t, "127.0.0.1:5199", cfg.Roster.ListenAddr())
}

func TestLoad_FullConfigRoundTrips(t *testing.T) {
	writeConfig(t, `
location_name: PDX
nats:
  url: nats://action-delay-api:4222
  compression: false
slack:
  webhook_url: https://hooks.slack.test/x
roster:
  listen_port: 6000
  break_open_fraction: 0.5
  probe_targets:
    - name: tyler
      v4_url: https://v4.tyler.ms/
      v6_url: https://v6.tyler.ms/
    - name: bunny
      v4_url: https://dual.bunny.test/
      v6_url: https://dual.bunny.test/
locations:
  - name: LIS
    compression: true
    display_name: Lisbon
  - name: HKG
    net_type: 1
  - name: AMS
    policy: V6PreferredFallback
    nats_name: AMS-2
    dns_resolve_override: 1.2.3.4
  - name: CDG
    disabled: true
`)

	cfg, err := config.Load()
	require.NoError(t, err)

	assert.False(t, cfg.NATS.Compression)
	assert.Equal(t, "nats://action-delay-api:4222", cfg.NATS.URL, "an explicit url overrides the loopback default")
	assert.Equal(t, 6000, cfg.Roster.ListenPort)
	require.Len(t, cfg.Roster.ProbeTargets, 2)
	require.Len(t, cfg.Locations, 4)

	lis := cfg.Locations[0]
	assert.Equal(t, "Lisbon", lis.Label())
	assert.Equal(t, "LIS", lis.SubjectName())
	require.NotNil(t, lis.Compression)
	assert.True(t, *lis.Compression)

	hkg := cfg.Locations[1]
	require.NotNil(t, hkg.NetType)
	assert.Equal(t, config.NetIPv4, *hkg.NetType)
	assert.Equal(t, config.PolicyAuto, hkg.EffectivePolicy(), "unset policy reads as Auto")

	ams := cfg.Locations[2]
	assert.Equal(t, config.PolicyV6PreferredFallback, ams.Policy)
	assert.Equal(t, "AMS-2", ams.SubjectName(), "NATSName wins over Name")
	require.NotNil(t, ams.DNSResolveOverride)
	assert.Equal(t, "1.2.3.4", *ams.DNSResolveOverride)

	assert.True(t, cfg.Locations[3].Disabled)
	assert.Equal(t, "CDG", cfg.Locations[3].Label(), "no DisplayName falls back to Name")
}

func TestLoad_PolicyIsCaseInsensitive(t *testing.T) {
	writeConfig(t, `
nats:
  url: nats://127.0.0.1:4222
roster:
  probe_targets:
    - name: tyler
      v4_url: https://v4.tyler.ms/
      v6_url: https://v6.tyler.ms/
locations:
  - name: LIS
    policy: v6preferredfallback
  - name: AMS
    policy: V4PREFERREDFALLBACK
`)

	cfg, err := config.Load()
	require.NoError(t, err)
	assert.Equal(t, config.PolicyV6PreferredFallback, cfg.Locations[0].Policy)
	assert.Equal(t, config.PolicyV4PreferredFallback, cfg.Locations[1].Policy)
}

func TestLoad_NetTypeZeroMeansNoOverride(t *testing.T) {
	// The existing C# roster spells "unconstrained" both ways - absent, and as the Either
	// enum value 0. A straight port must not fail to start over that.
	writeConfig(t, `
nats:
  url: nats://127.0.0.1:4222
roster:
  probe_targets:
    - name: tyler
      v4_url: https://v4.tyler.ms/
      v6_url: https://v6.tyler.ms/
locations:
  - name: GRU
    net_type: 0
  - name: HKG
    net_type: 1
`)

	cfg, err := config.Load()
	require.NoError(t, err)

	assert.Nil(t, cfg.Locations[0].NetType, "Either collapses to no override, so both families are probed")
	require.NotNil(t, cfg.Locations[1].NetType)
	assert.Equal(t, config.NetIPv4, *cfg.Locations[1].NetType)
}

func TestLoad_EnvOverridesNestedKeys(t *testing.T) {
	writeConfig(t, minimalYAML)
	t.Setenv("ROSTER_LISTEN_PORT", "7777")
	t.Setenv("NATS_URL", "nats://override:4222")

	cfg, err := config.Load()
	require.NoError(t, err)
	assert.Equal(t, 7777, cfg.Roster.ListenPort)
	assert.Equal(t, "nats://override:4222", cfg.NATS.URL)
}

func TestResolvedStatePath(t *testing.T) {
	assert.Equal(t, filepath.Join("state", "roster-state.json"), config.Roster{}.ResolvedStatePath())
	assert.Equal(t, "/custom/s.json", config.Roster{StatePath: "/custom/s.json"}.ResolvedStatePath())
}

func TestProbeTarget_URLFor(t *testing.T) {
	target := config.ProbeTarget{Name: "t", V4URL: "http://v4/", V6URL: "http://v6/"}
	assert.Equal(t, "http://v4/", target.URLFor(config.NetIPv4))
	assert.Equal(t, "http://v6/", target.URLFor(config.NetIPv6))
	assert.Equal(t, "http://v4/", target.URLFor(config.NetEither), "Either falls back to the v4 url")
}

func TestValidate_RejectsBadConfig(t *testing.T) {
	ipv4 := config.NetIPv4
	either := config.NetEither

	base := func() *config.Config {
		return &config.Config{
			NATS:      config.NATSConfig{URL: "nats://127.0.0.1:4222"},
			Locations: []config.Location{{Name: "LIS", Policy: config.PolicyAuto}},
			Roster: config.Roster{
				ListenPort:           5199,
				ProbeTimeoutMs:       8000,
				CheckIntervalSeconds: 30,
				FailuresToDisable:    4,
				SuccessesToEnable:    6,
				EscalateAfterMinutes: 60,
				StateMaxAgeMinutes:   60,
				BreakOpenFraction:    0.8,
				ProbeTargets: []config.ProbeTarget{
					{Name: "tyler", V4URL: "http://v4/", V6URL: "http://v6/"},
				},
			},
		}
	}

	require.NoError(t, base().Validate(), "the baseline must be valid or the rest of this test is meaningless")

	tests := []struct {
		name    string
		mutate  func(*config.Config)
		wantErr string
	}{
		{"no nats url", func(c *config.Config) { c.NATS.URL = "" }, "nats.url is required"},
		{"no locations", func(c *config.Config) { c.Locations = nil }, "at least one location"},
		{"unnamed location", func(c *config.Config) { c.Locations[0].Name = " " }, "name is required"},
		{
			// Case-only duplicates would silently share hysteresis counters.
			"case-insensitive duplicate location",
			func(c *config.Config) {
				c.Locations = append(c.Locations, config.Location{Name: "lis", Policy: config.PolicyAuto})
			},
			"duplicate location name",
		},
		{"net_type Either as an override", func(c *config.Config) { c.Locations[0].NetType = &either }, "must be 1 (IPv4) or 2 (IPv6)"},
		{"unknown policy", func(c *config.Config) { c.Locations[0].Policy = "Nonsense" }, "unknown policy"},
		{"no probe targets", func(c *config.Config) { c.Roster.ProbeTargets = nil }, "at least one entry"},
		{
			"probe target with no urls",
			func(c *config.Config) { c.Roster.ProbeTargets[0] = config.ProbeTarget{Name: "empty"} },
			"at least one of v4_url/v6_url",
		},
		{
			// Silent and severe: every location's IPv6 fails identically, the whole fleet
			// narrows to IPv4, and break-open does not catch it because nothing is disabled.
			"no target can serve a family that locations actually probe",
			func(c *config.Config) {
				c.Roster.ProbeTargets = []config.ProbeTarget{{Name: "tyler", V4URL: "http://v4/"}}
			},
			"no probe target has a IPv6 url",
		},
		{"zero escalate_after_minutes", func(c *config.Config) { c.Roster.EscalateAfterMinutes = 0 }, "escalate_after_minutes"},
		{"zero state_max_age_minutes", func(c *config.Config) { c.Roster.StateMaxAgeMinutes = 0 }, "state_max_age_minutes"},
		{"zero check_interval_seconds", func(c *config.Config) { c.Roster.CheckIntervalSeconds = 0 }, "check_interval_seconds"},
		{
			// Consumers append a path verbatim, so this becomes host//http and 404s.
			"url with a trailing slash",
			func(c *config.Config) { c.Locations[0].URL = strPtr("https://host:7844/") },
			"must not end in a slash",
		},
		{
			"relative url",
			func(c *config.Config) { c.Locations[0].URL = strPtr("host:7844") },
			"must be an absolute http or https URL",
		},
		{
			"non-http scheme",
			func(c *config.Config) { c.Locations[0].URL = strPtr("ftp://host:7844") },
			"must be an absolute http or https URL",
		},
		{
			"url with no host",
			func(c *config.Config) { c.Locations[0].URL = strPtr("https://:7844") },
			"has no host",
		},
		{
			"empty url",
			func(c *config.Config) { c.Locations[0].URL = strPtr("  ") },
			"omit the field instead",
		},
		{
			"duplicate probe target name",
			func(c *config.Config) {
				c.Roster.ProbeTargets = append(c.Roster.ProbeTargets, config.ProbeTarget{Name: "tyler", V4URL: "http://x/"})
			},
			"duplicate probe target name",
		},
		{"zero failures_to_disable", func(c *config.Config) { c.Roster.FailuresToDisable = 0 }, "failures_to_disable"},
		{"zero successes_to_enable", func(c *config.Config) { c.Roster.SuccessesToEnable = 0 }, "successes_to_enable"},
		{"fraction above 1", func(c *config.Config) { c.Roster.BreakOpenFraction = 1.5 }, "break_open_fraction"},
		{"fraction of zero", func(c *config.Config) { c.Roster.BreakOpenFraction = 0 }, "break_open_fraction"},
		{"bad port", func(c *config.Config) { c.Roster.ListenPort = 0 }, "listen_port"},
		{"zero probe timeout", func(c *config.Config) { c.Roster.ProbeTimeoutMs = 0 }, "probe_timeout_ms"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			cfg := base()
			tt.mutate(cfg)
			err := cfg.Validate()
			require.Error(t, err)
			assert.Contains(t, err.Error(), tt.wantErr)
		})
	}

	t.Run("net_type IPv4 override is accepted", func(t *testing.T) {
		cfg := base()
		cfg.Locations[0].NetType = &ipv4
		assert.NoError(t, cfg.Validate())
	})
}

func TestLoad_InvalidConfigIsRejected(t *testing.T) {
	writeConfig(t, `
nats:
  url: ""
locations: []
`)
	_, err := config.Load()
	require.Error(t, err)
	assert.Contains(t, err.Error(), "config validation failed")
}

func TestNetType_String(t *testing.T) {
	assert.Equal(t, "IPv4", config.NetIPv4.String())
	assert.Equal(t, "IPv6", config.NetIPv6.String())
	assert.Equal(t, "dual-stack", config.NetEither.String())
}

func TestValidate_FamilyCoverageFollowsWhatIsActuallyProbed(t *testing.T) {
	// A v4-only target set is fine when every enabled location is pinned to IPv4, because
	// nothing will ever probe IPv6.
	v4 := config.NetIPv4
	cfg := &config.Config{
		NATS: config.NATSConfig{URL: "nats://127.0.0.1:4222"},
		Locations: []config.Location{
			{Name: "HKG", NetType: &v4, Policy: config.PolicyAuto},
			{Name: "CDG", Policy: config.PolicyAuto, Disabled: true},
		},
		Roster: config.Roster{
			ListenPort: 5199, ProbeTimeoutMs: 8000, CheckIntervalSeconds: 30,
			FailuresToDisable: 4, SuccessesToEnable: 6, EscalateAfterMinutes: 60,
			StateMaxAgeMinutes: 60, BreakOpenFraction: 0.8,
			ProbeTargets: []config.ProbeTarget{{Name: "tyler", V4URL: "http://v4/"}},
		},
	}
	assert.NoError(t, cfg.Validate(), "a disabled location is never probed, so it needs no coverage")

	cfg.Locations = append(cfg.Locations, config.Location{Name: "LIS", Policy: config.PolicyAuto})
	err := cfg.Validate()
	require.Error(t, err, "LIS is dual-stack, so IPv6 now needs a target")
	assert.Contains(t, err.Error(), "no probe target has a IPv6 url")
}

func TestCheckInterval_IsFlooredWhereItIsRead(t *testing.T) {
	// Flooring at the call site let the served CycleIntervalSeconds disagree with the real
	// cadence; consumers use that value for staleness.
	assert.Equal(t, 30*time.Second, config.Roster{CheckIntervalSeconds: 30}.CheckInterval())
	assert.Equal(t, config.MinCheckInterval, config.Roster{CheckIntervalSeconds: 1}.CheckInterval())
}

func TestProbedFamilies(t *testing.T) {
	v4, v6 := config.NetIPv4, config.NetIPv6
	assert.Equal(t, []config.NetType{config.NetIPv4, config.NetIPv6}, config.Location{Name: "LIS"}.ProbedFamilies())
	assert.Equal(t, []config.NetType{config.NetIPv4}, config.Location{Name: "HKG", NetType: &v4}.ProbedFamilies())
	assert.Equal(t, []config.NetType{config.NetIPv6}, config.Location{Name: "AMS", NetType: &v6}.ProbedFamilies())
}

func TestValidate_AcceptsRealTransportURLs(t *testing.T) {
	// The shapes actually deployed: a bare IP over TLS and internal hostnames, both on a
	// non-standard port and neither with a trailing slash.
	for _, raw := range []string{
		"https://192.0.2.10:7844",
		"https://edge-collector-1:7844",
		"https://edge-collector-2:7844",
		"https://edge-worker-3:7844",
		"http://127.0.0.1:7843",
	} {
		t.Run(raw, func(t *testing.T) {
			cfg := &config.Config{
				NATS:      config.NATSConfig{URL: "nats://127.0.0.1:4222"},
				Locations: []config.Location{{Name: "LIS", Policy: config.PolicyAuto, URL: strPtr(raw)}},
				Roster: config.Roster{
					ListenPort: 5199, ProbeTimeoutMs: 8000, CheckIntervalSeconds: 30,
					FailuresToDisable: 4, SuccessesToEnable: 6, EscalateAfterMinutes: 60,
					StateMaxAgeMinutes: 60, BreakOpenFraction: 0.8,
					ProbeTargets: []config.ProbeTarget{{Name: "t", V4URL: "http://v4/", V6URL: "http://v6/"}},
				},
			}
			assert.NoError(t, cfg.Validate())
		})
	}
}

func TestLoad_ReadsTheTransportURL(t *testing.T) {
	writeConfig(t, `
nats:
  url: nats://127.0.0.1:4222
roster:
  probe_targets:
    - name: tyler
      v4_url: https://v4.tyler.ms/
      v6_url: https://v6.tyler.ms/
locations:
  - name: SYD
    url: https://edge-collector-1:7844
  - name: LIS
`)

	cfg, err := config.Load()
	require.NoError(t, err)

	require.NotNil(t, cfg.Locations[0].URL)
	assert.Equal(t, "https://edge-collector-1:7844", *cfg.Locations[0].URL)
	assert.Nil(t, cfg.Locations[1].URL, "a location without one stays absent, not empty")
}

func strPtr(s string) *string { return &s }
