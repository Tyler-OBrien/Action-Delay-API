// Package roster decides which locations are healthy and shapes the roster we serve.
package roster

import (
	"time"

	"action-delay-api-healthchecks/v2/internal/config"
)

// Roster status values.
const (
	StatusHealthy    = "Healthy"
	StatusDegraded   = "Degraded"
	StatusBrokenOpen = "BrokenOpen"
	StatusWarming    = "Warming"
)

// Response is the body served at /internal/locations.
//
// The JSON here is a contract with Action-Delay-API-Core, which deserializes Locations
// straight into its own List<Location>. Two rules keep that working and are pinned by the
// golden-file test:
//
//   - Keys are PascalCase, and enums are numbers.
//   - C# omits nulls but writes false and 0. Go's omitempty drops false and 0 too, so every
//     nullable field is a pointer with omitempty and every required field carries no option.
type Response struct {
	GeneratedAtUtc       time.Time       `json:"GeneratedAtUtc"`
	Producer             string          `json:"Producer"`
	CycleIntervalSeconds int             `json:"CycleIntervalSeconds"`
	Status               string          `json:"Status"`
	StatusReason         *string         `json:"StatusReason,omitempty"`
	TotalConfigured      int             `json:"TotalConfigured"`
	EnabledCount         int             `json:"EnabledCount"`
	Locations            []LocationEntry `json:"Locations"`
}

// LeanLocation is one location as a consumer sees it: deliberately the same shape as a
// Base.Locations entry in the old appsettings.json, so Core deserializes it straight into
// List<Location> with no mapping code.
//
// All eight fields earn their place - NATSName builds the NATS subject, URL feeds the HTTP
// transport, DNSResolveOverride and Compression are copied onto every probe request, and
// DisplayName labels logs. Entries look short only because the nullable ones are omitted.
type LeanLocation struct {
	Name               string          `json:"Name"`
	NATSName           *string         `json:"NATSName,omitempty"`
	URL                *string         `json:"URL,omitempty"`
	DisplayName        *string         `json:"DisplayName,omitempty"`
	Disabled           bool            `json:"Disabled"`
	NetType            *config.NetType `json:"NetType,omitempty"`
	DNSResolveOverride *string         `json:"DNSResolveOverride,omitempty"`
	Compression        *bool           `json:"Compression,omitempty"`
}

// LocationEntry is the debug view: the same entry plus what we measured to get there.
//
// LeanLocation is embedded rather than duplicated, so the consumer shape and the debug shape
// cannot drift apart. encoding/json flattens embedded structs, so this marshals to exactly the
// same keys it always has.
type LocationEntry struct {
	LeanLocation
	Diagnostics *Diagnostics `json:"Diagnostics,omitempty"`
}

// Health verdicts, as served in Diagnostics.
const (
	HealthOk       = "ok"
	HealthDegraded = "degraded"
	HealthDown     = "down"
	// HealthRestarting is a location that is off the roster because its worker said it would go offline.
	HealthRestarting = "restarting"
)

// Diagnostics explains why a location looks the way it does, for a human curling the endpoint
// and for the status page.
type Diagnostics struct {
	// Health is the verdict a consumer wants: ok, degraded, down or restarting.
	//
	// Derived here because the distinction that matters - a location pinned to one family by
	// config is running as intended, one narrowed by health is not - is easy to get wrong, and
	// getting it wrong is what made the whole fleet read as degraded before. A consumer
	// re-deriving it from NetType and ConfiguredNetType would be free to make the same mistake.
	Health            string             `json:"Health"`
	Policy            string             `json:"Policy"`
	ConfiguredNetType *config.NetType    `json:"ConfiguredNetType,omitempty"`
	SinceUtc          *time.Time         `json:"SinceUtc,omitempty"`
	IPv4              *FamilyDiagnostics `json:"IPv4,omitempty"`
	IPv6              *FamilyDiagnostics `json:"IPv6,omitempty"`
}

// FamilyDiagnostics is the debounced view of one address family.
type FamilyDiagnostics struct {
	Up                  bool    `json:"Up"`
	ConsecutiveFailures int     `json:"ConsecutiveFailures"`
	WonBy               *string `json:"WonBy,omitempty"`
	LastError           *string `json:"LastError,omitempty"`
}

// entryFromConfig copies a configured location through verbatim, with no health applied.
func entryFromConfig(location config.Location) LocationEntry {
	return LocationEntry{LeanLocation: LeanLocation{
		Name:               location.Name,
		NATSName:           location.NATSName,
		URL:                location.URL,
		DisplayName:        location.DisplayName,
		Disabled:           location.Disabled,
		NetType:            location.NetType,
		DNSResolveOverride: location.DNSResolveOverride,
		Compression:        location.Compression,
	}}
}

// LeanResponse is the consumer API: the roster plus just enough to judge whether to trust it.
//
// The three fields are exactly what Action-Delay-API-Core binds. GeneratedAtUtc is not optional
// - a consumer that reads it as a zero value computes an enormous age, decides the producer is
// wedged, and silently falls back to its own static config.
type LeanResponse struct {
	GeneratedAtUtc time.Time      `json:"GeneratedAtUtc"`
	Status         string         `json:"Status"`
	Locations      []LeanLocation `json:"Locations"`
}

// Lean strips the diagnostics and the host-level detail, leaving the consumer view.
//
// includeURL adds the per-location HTTP transport endpoint. It is withheld by default because
// only a consumer not using NATS can act on it, and it is internal infrastructure detail on an
// endpoint with no authentication.
func (r *Response) Lean(includeURL bool) *LeanResponse {
	locations := make([]LeanLocation, 0, len(r.Locations))
	for _, entry := range r.Locations {
		// Disabled entries stay: consumers need to see a location was taken out, not merely
		// that it vanished. Core marks those rows disabled in Postgres off exactly this.
		location := entry.LeanLocation
		if !includeURL {
			location.URL = nil
		}
		locations = append(locations, location)
	}
	return &LeanResponse{
		GeneratedAtUtc: r.GeneratedAtUtc,
		Status:         r.Status,
		Locations:      locations,
	}
}

// BuildFromConfig serves the configured roster verbatim, with no health evaluation applied.
// This is what the break-open rail falls back to, and what we serve before the first cycle.
func BuildFromConfig(cfg *config.Config, now time.Time, status string, reason string) *Response {
	entries := make([]LocationEntry, 0, len(cfg.Locations))
	enabled := 0
	for _, location := range cfg.Locations {
		entries = append(entries, entryFromConfig(location))
		if !location.Disabled {
			enabled++
		}
	}

	return &Response{
		GeneratedAtUtc:       now.UTC(),
		Producer:             cfg.LocationName,
		CycleIntervalSeconds: cfg.Roster.CheckIntervalSeconds,
		Status:               status,
		StatusReason:         optionalString(reason),
		TotalConfigured:      len(entries),
		EnabledCount:         enabled,
		Locations:            entries,
	}
}

// BuildFromRestoredState serves the last persisted verdicts before the first probe cycle has
// run. Without it a restart would serve every location as configured for up to a cycle,
// briefly re-admitting locations we already know are dead.
func BuildFromRestoredState(cfg *config.Config, state *State, now time.Time) *Response {
	response := BuildFromConfig(cfg, now, StatusDegraded,
		"Restored from the last persisted snapshot; the first probe cycle has not run yet.")

	enabled := 0
	for i := range response.Locations {
		entry := &response.Locations[i]
		// A location disabled in config stays disabled regardless of what we last measured.
		if !cfg.Locations[i].Disabled {
			if persisted, ok := state.Get(entry.Name); ok {
				entry.Disabled = persisted.Disabled
				entry.NetType = persisted.AdvertisedNetType
			}
		}
		if !entry.Disabled {
			enabled++
		}
	}
	response.EnabledCount = enabled

	return response
}

func optionalString(value string) *string {
	if value == "" {
		return nil
	}
	return &value
}
