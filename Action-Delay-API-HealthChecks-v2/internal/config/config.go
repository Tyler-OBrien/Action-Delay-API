// Package config loads and validates the health check service configuration.
package config

import (
	"errors"
	"fmt"
	"net/url"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/spf13/viper"
)

// NetType is the address family constraint carried on the wire. The numeric values are
// the contract with the edge workers and with Action-Delay-API-Core; they must not change.
type NetType int

const (
	NetEither NetType = 0
	NetIPv4   NetType = 1
	NetIPv6   NetType = 2
)

func (n NetType) String() string {
	switch n {
	case NetIPv4:
		return "IPv4"
	case NetIPv6:
		return "IPv6"
	default:
		return "dual-stack"
	}
}

// Policy decides which family we advertise to consumers. It is producer-side only and is
// never serialized onto the roster; consumers only ever see a plain NetType.
type Policy string

const (
	PolicyAuto                Policy = "Auto"
	PolicyV6PreferredFallback Policy = "V6PreferredFallback"
	PolicyV4PreferredFallback Policy = "V4PreferredFallback"
)

// Config is the whole service configuration, loaded from config.yaml plus env overrides.
type Config struct {
	LocationName string       `mapstructure:"location_name"`
	NATS         NATSConfig   `mapstructure:"nats"`
	Sentry       SentryConfig `mapstructure:"sentry"`
	Slack        SlackConfig  `mapstructure:"slack"`
	Roster       Roster       `mapstructure:"roster"`
	Locations    []Location   `mapstructure:"locations"`
}

type NATSConfig struct {
	URL string `mapstructure:"url"`
	// Compression turns on zstd dictionary compression for every request. Individual
	// locations can opt in on their own; this is the fleet-wide switch.
	Compression bool `mapstructure:"compression"`
}

type SentryConfig struct {
	DSN      string `mapstructure:"dsn"`
	Disabled bool   `mapstructure:"disabled"`
}

type SlackConfig struct {
	WebhookURL string `mapstructure:"webhook_url"`
}

// Roster holds the knobs for the probe/evaluate/serve cycle.
type Roster struct {
	ListenAddress        string  `mapstructure:"listen_address"`
	ListenPort           int     `mapstructure:"listen_port"`
	CheckIntervalSeconds int     `mapstructure:"check_interval_seconds"`
	ProbeTimeoutMs       int     `mapstructure:"probe_timeout_ms"`
	FailuresToDisable    int     `mapstructure:"failures_to_disable"`
	SuccessesToEnable    int     `mapstructure:"successes_to_enable"`
	BreakOpenFraction    float64 `mapstructure:"break_open_fraction"`
	StatePath            string  `mapstructure:"state_path"`
	StateMaxAgeMinutes   int     `mapstructure:"state_max_age_minutes"`
	// EscalateAfterMinutes is how long a location stays broken before we say so a second
	// time. It fires once per occurrence, not on a repeating timer.
	EscalateAfterMinutes int           `mapstructure:"escalate_after_minutes"`
	ProbeTargets         []ProbeTarget `mapstructure:"probe_targets"`
}

// MinCheckInterval floors the probe cadence so a typo cannot turn the loop into a busy loop
// against the whole fleet.
const MinCheckInterval = 5 * time.Second

// CheckInterval is the cadence actually used. Applying the floor here rather than at the call
// site keeps the value we advertise to consumers equal to the one we really run at.
func (r Roster) CheckInterval() time.Duration {
	interval := time.Duration(r.CheckIntervalSeconds) * time.Second
	if interval < MinCheckInterval {
		return MinCheckInterval
	}
	return interval
}

// ResolvedStatePath is where the hysteresis counters are persisted between restarts.
func (r Roster) ResolvedStatePath() string {
	if strings.TrimSpace(r.StatePath) != "" {
		return r.StatePath
	}
	return filepath.Join("state", "roster-state.json")
}

// ListenAddr is the host:port the roster endpoint binds to.
func (r Roster) ListenAddr() string {
	return fmt.Sprintf("%s:%d", r.ListenAddress, r.ListenPort)
}

// ProbeTarget is one independent provider we race against. Split-host providers set both
// URLs to different hostnames; dual-stack providers set the same URL twice.
type ProbeTarget struct {
	Name  string `mapstructure:"name"`
	V4URL string `mapstructure:"v4_url"`
	V6URL string `mapstructure:"v6_url"`
}

// URLFor returns the URL to probe for a family, or "" when this target cannot serve it.
func (p ProbeTarget) URLFor(family NetType) string {
	if family == NetIPv6 {
		return p.V6URL
	}
	return p.V4URL
}

// Location is one edge location. The field set mirrors Action-Delay-API-Core's Location
// because the roster we serve is deserialized straight into it.
type Location struct {
	Name        string  `mapstructure:"name"`
	NATSName    *string `mapstructure:"nats_name"`
	URL         *string `mapstructure:"url"`
	DisplayName *string `mapstructure:"display_name"`
	// Disabled quick-disables a location: never probed, but still served so consumers
	// and the public API keep seeing it as deliberately off.
	Disabled bool `mapstructure:"disabled"`
	// NetType is a hard override. Only this family is probed and it is never widened.
	NetType *NetType `mapstructure:"net_type"`
	// Policy is ignored when NetType is set.
	Policy             Policy  `mapstructure:"policy"`
	DNSResolveOverride *string `mapstructure:"dns_resolve_override"`
	Compression        *bool   `mapstructure:"compression"`
}

// SubjectName is the NATS subject suffix for this location.
func (l Location) SubjectName() string {
	if l.NATSName != nil && *l.NATSName != "" {
		return *l.NATSName
	}
	return l.Name
}

// Label is the human-facing name used in logs and alerts.
func (l Location) Label() string {
	if l.DisplayName != nil && *l.DisplayName != "" {
		return *l.DisplayName
	}
	return l.Name
}

// EffectivePolicy is the policy actually in force, defaulting to Auto.
func (l Location) EffectivePolicy() Policy {
	if l.Policy == "" {
		return PolicyAuto
	}
	return l.Policy
}

// ProbedFamilies returns the address families worth measuring for this location. A hard
// NetType override narrows it to one, since the other is unused by configuration.
func (l Location) ProbedFamilies() []NetType {
	if l.NetType != nil {
		switch *l.NetType {
		case NetIPv4:
			return []NetType{NetIPv4}
		case NetIPv6:
			return []NetType{NetIPv6}
		}
	}
	return []NetType{NetIPv4, NetIPv6}
}

// Load reads config.yaml from the working directory or the install root, applies env
// overrides and defaults, then normalizes and validates.
func Load() (*Config, error) {
	v := viper.New()
	v.SetConfigName("config")
	v.SetConfigType("yaml")
	v.AddConfigPath(".")
	v.AddConfigPath("/opt/action-delay-api-healthchecks-v2/")

	// Nested keys use _ as the separator: roster.listen_port -> ROSTER_LISTEN_PORT.
	v.SetEnvKeyReplacer(strings.NewReplacer(".", "_"))
	v.AutomaticEnv()

	setDefaults(v)

	if err := v.ReadInConfig(); err != nil {
		var notFound viper.ConfigFileNotFoundError
		if !errors.As(err, &notFound) {
			return nil, fmt.Errorf("config file found but failed to parse: %w", err)
		}
		// Not found is fine - env vars and defaults may be enough.
	}

	cfg := &Config{}
	if err := v.Unmarshal(cfg); err != nil {
		return nil, fmt.Errorf("unmarshal config: %w", err)
	}

	cfg.normalize()
	if err := cfg.Validate(); err != nil {
		return nil, err
	}
	return cfg, nil
}

func setDefaults(v *viper.Viper) {
	// This service runs on every machine and talks to the NATS on that machine.
	v.SetDefault("nats.url", "nats://127.0.0.1:4222")
	// Registering nested defaults is what lets AutomaticEnv resolve them.
	v.SetDefault("nats.compression", true)
	v.SetDefault("sentry.dsn", "")
	v.SetDefault("sentry.disabled", false)
	v.SetDefault("slack.webhook_url", "")
	v.SetDefault("location_name", "")

	v.SetDefault("roster.listen_address", "127.0.0.1")
	v.SetDefault("roster.listen_port", 5199)
	v.SetDefault("roster.check_interval_seconds", 30)
	v.SetDefault("roster.probe_timeout_ms", 8000)
	v.SetDefault("roster.failures_to_disable", 4)
	v.SetDefault("roster.successes_to_enable", 6)
	v.SetDefault("roster.break_open_fraction", 0.80)
	v.SetDefault("roster.state_path", "")
	v.SetDefault("roster.state_max_age_minutes", 60)
	v.SetDefault("roster.escalate_after_minutes", 60)
}

// normalize makes config forgiving about spellings that mean the same thing.
func (c *Config) normalize() {
	for i := range c.Locations {
		switch strings.ToLower(string(c.Locations[i].Policy)) {
		case "", "auto":
			c.Locations[i].Policy = PolicyAuto
		case "v6preferredfallback":
			c.Locations[i].Policy = PolicyV6PreferredFallback
		case "v4preferredfallback":
			c.Locations[i].Policy = PolicyV4PreferredFallback
		}

		// net_type: 0 is Either, which is what "no constraint" already means. The C# config
		// spells it both ways, so accept it and collapse it to no override rather than
		// failing to start on a straight port of an existing roster.
		if net := c.Locations[i].NetType; net != nil && *net == NetEither {
			c.Locations[i].NetType = nil
		}
	}
}

// Validate rejects configuration that would otherwise fail silently or wrongly at runtime.
func (c *Config) Validate() error {
	var errs []string

	if strings.TrimSpace(c.NATS.URL) == "" {
		errs = append(errs, "nats.url is required")
	}
	if len(c.Locations) == 0 {
		errs = append(errs, "at least one location must be configured")
	}

	// Location state is keyed case-insensitively, so two locations differing only by case
	// would silently share hysteresis counters.
	seen := make(map[string]bool, len(c.Locations))
	for i, loc := range c.Locations {
		if strings.TrimSpace(loc.Name) == "" {
			errs = append(errs, fmt.Sprintf("locations[%d].name is required", i))
			continue
		}
		key := strings.ToLower(loc.Name)
		if seen[key] {
			errs = append(errs, fmt.Sprintf("duplicate location name %q (names are case-insensitive)", loc.Name))
		}
		seen[key] = true

		if loc.NetType != nil && *loc.NetType != NetIPv4 && *loc.NetType != NetIPv6 {
			errs = append(errs, fmt.Sprintf("locations[%d] (%s): net_type override must be 1 (IPv4) or 2 (IPv6)", i, loc.Name))
		}
		switch loc.Policy {
		case PolicyAuto, PolicyV6PreferredFallback, PolicyV4PreferredFallback:
		default:
			errs = append(errs, fmt.Sprintf("locations[%d] (%s): unknown policy %q", i, loc.Name, loc.Policy))
		}

		if loc.URL != nil {
			if problem := validateTransportURL(*loc.URL); problem != "" {
				errs = append(errs, fmt.Sprintf("locations[%d] (%s): url %s", i, loc.Name, problem))
			}
		}
	}

	if len(c.Roster.ProbeTargets) == 0 {
		errs = append(errs, "roster.probe_targets must have at least one entry")
	}
	targetNames := make(map[string]bool, len(c.Roster.ProbeTargets))
	for i, t := range c.Roster.ProbeTargets {
		if strings.TrimSpace(t.Name) == "" {
			errs = append(errs, fmt.Sprintf("roster.probe_targets[%d].name is required", i))
		}
		if targetNames[t.Name] {
			errs = append(errs, fmt.Sprintf("duplicate probe target name %q", t.Name))
		}
		targetNames[t.Name] = true
		if strings.TrimSpace(t.V4URL) == "" && strings.TrimSpace(t.V6URL) == "" {
			errs = append(errs, fmt.Sprintf("roster.probe_targets[%d] (%s): at least one of v4_url/v6_url is required", i, t.Name))
		}
	}

	if c.Roster.FailuresToDisable < 1 {
		errs = append(errs, "roster.failures_to_disable must be at least 1")
	}
	if c.Roster.SuccessesToEnable < 1 {
		errs = append(errs, "roster.successes_to_enable must be at least 1")
	}
	if c.Roster.BreakOpenFraction <= 0 || c.Roster.BreakOpenFraction > 1 {
		errs = append(errs, "roster.break_open_fraction must be in (0, 1]")
	}
	if c.Roster.ListenPort < 1 || c.Roster.ListenPort > 65535 {
		errs = append(errs, "roster.listen_port must be a valid port")
	}
	if c.Roster.ProbeTimeoutMs < 1 {
		errs = append(errs, "roster.probe_timeout_ms must be positive")
	}
	if c.Roster.CheckIntervalSeconds < 1 {
		errs = append(errs, "roster.check_interval_seconds must be positive")
	}
	// Zero would make every escalation immediate, turning the one-shot notice into
	// per-cycle spam.
	if c.Roster.EscalateAfterMinutes < 1 {
		errs = append(errs, "roster.escalate_after_minutes must be at least 1")
	}
	// Zero would make every persisted snapshot instantly stale, so every restart would be a
	// cold start and no restart would ever suppress a re-alert.
	if c.Roster.StateMaxAgeMinutes < 1 {
		errs = append(errs, "roster.state_max_age_minutes must be at least 1")
	}

	errs = append(errs, c.validateProbeCoverage()...)

	if len(errs) > 0 {
		return fmt.Errorf("config validation failed: %s", strings.Join(errs, "; "))
	}
	return nil
}

// validateTransportURL rejects URL shapes that break the consumer silently.
//
// A consumer on the HTTP transport appends a path to this verbatim, so a trailing slash yields
// a doubled separator and a 404, and anything that is not an absolute http(s) URL turns into a
// relative request that fails without naming the location. Neither is diagnosable from the
// consumer's logs, so both are worth refusing here.
func validateTransportURL(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "is empty; omit the field instead"
	}
	if strings.HasSuffix(trimmed, "/") {
		return "must not end in a slash - consumers append a path to it verbatim"
	}

	parsed, err := url.Parse(trimmed)
	if err != nil {
		return fmt.Sprintf("is not a valid URL: %v", err)
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return fmt.Sprintf("must be an absolute http or https URL, got %q", raw)
	}
	// Hostname() rather than Host: "https://:7844" has a Host but no actual hostname.
	if parsed.Hostname() == "" {
		return fmt.Sprintf("has no host: %q", raw)
	}
	return ""
}

// validateProbeCoverage catches a config where some location probes a family that no target can
// serve. Left alone that is silent and severe: the family fails for every location at once, the
// whole fleet narrows to the other one, and the break-open rail does not catch it because it
// counts disabled locations, not collapsed families.
func (c *Config) validateProbeCoverage() []string {
	needed := make(map[NetType]string)
	for _, location := range c.Locations {
		if location.Disabled {
			continue
		}
		for _, family := range location.ProbedFamilies() {
			if _, ok := needed[family]; !ok {
				needed[family] = location.Name
			}
		}
	}

	var errs []string
	for family, because := range needed {
		covered := false
		for _, target := range c.Roster.ProbeTargets {
			if strings.TrimSpace(target.URLFor(family)) != "" {
				covered = true
				break
			}
		}
		if !covered {
			errs = append(errs, fmt.Sprintf(
				"no probe target has a %s url, but %s (and possibly others) probes %s",
				family, because, family))
		}
	}
	sort.Strings(errs) // map iteration order would otherwise make the message unstable
	return errs
}
