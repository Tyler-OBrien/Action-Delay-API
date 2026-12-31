package roster

import (
	"strings"
	"time"

	"action-delay-api-healthchecks/v2/internal/config"
)

// Canonical states are the coarse "what did we last tell Slack" values. Comparing these
// rather than raw fields keeps us from alerting on changes nobody cares about.
const (
	CanonicalOk     = "ok"
	CanonicalDown   = "down"
	CanonicalV4Only = "v4only"
	CanonicalV6Only = "v6only"
)

func canonicalFor(disabled bool, advertised *config.NetType) string {
	switch {
	case disabled:
		return CanonicalDown
	case advertised != nil && *advertised == config.NetIPv4:
		return CanonicalV4Only
	case advertised != nil && *advertised == config.NetIPv6:
		return CanonicalV6Only
	default:
		return CanonicalOk
	}
}

// FamilyState is the debounced view of one address family, not the last raw probe.
type FamilyState struct {
	Up                  bool       `json:"Up"`
	ConsecutiveFailures int        `json:"ConsecutiveFailures"`
	ConsecutiveSuccess  int        `json:"ConsecutiveSuccesses"`
	LastError           *string    `json:"LastError,omitempty"`
	WonBy               *string    `json:"WonBy,omitempty"`
	LastSuccessUtc      *time.Time `json:"LastSuccessUtc,omitempty"`
}

// clone deep-copies, including the pointer fields. A shallow copy would share them with the
// Response currently being served to HTTP readers, so any future code that wrote *through* a
// pointer rather than reassigning it would be a data race.
func (f FamilyState) clone() FamilyState {
	out := f
	out.LastError = copyString(f.LastError)
	out.WonBy = copyString(f.WonBy)
	out.LastSuccessUtc = copyTime(f.LastSuccessUtc)
	return out
}

func copyString(value *string) *string {
	if value == nil {
		return nil
	}
	copied := *value
	return &copied
}

func copyTime(value *time.Time) *time.Time {
	if value == nil {
		return nil
	}
	copied := *value
	return &copied
}

// LocationState is everything we remember about one location between cycles.
type LocationState struct {
	Disabled          bool            `json:"Disabled"`
	AdvertisedNetType *config.NetType `json:"AdvertisedNetType,omitempty"`
	SinceUtc          *time.Time      `json:"SinceUtc,omitempty"`
	IPv4              FamilyState     `json:"IPv4"`
	IPv6              FamilyState     `json:"IPv6"`
	// AlertedState is the last state we told Slack about. Persisted so a restart does not
	// re-alert for everything that is still down.
	AlertedState string `json:"AlertedState,omitempty"`
	// LastAlertUtc is when we last actually told someone about this location - the
	// state-change announcement or the most recent repeat. The repeat clock runs from it, so a
	// location that just broke gets a full interval of quiet before the first reminder.
	//
	// Nil means we have never said anything about it, which repeats immediately: that is what
	// makes a location broken through the cold-start quiet window alert as soon as we may
	// speak, rather than staying silent for a full interval.
	LastAlertUtc *time.Time `json:"LastAlertUtc,omitempty"`
	// Restart is the last time its worker said it would go offline, if it ever did.
	Restart *Restart `json:"Restart,omitempty"`
}

func (l *LocationState) clone() *LocationState {
	out := *l
	out.IPv4 = l.IPv4.clone()
	out.IPv6 = l.IPv6.clone()
	out.SinceUtc = copyTime(l.SinceUtc)
	out.LastAlertUtc = copyTime(l.LastAlertUtc)
	if l.AdvertisedNetType != nil {
		net := *l.AdvertisedNetType
		out.AdvertisedNetType = &net
	}
	if l.Restart != nil {
		restart := *l.Restart
		out.Restart = &restart
	}
	return &out
}

// newLocationState starts a location off assumed healthy, so a newly configured location has
// to fail FailuresToDisable times before it is pulled rather than being disabled on sight.
func newLocationState() *LocationState {
	return &LocationState{
		IPv4: FamilyState{Up: true},
		IPv6: FamilyState{Up: true},
	}
}

// State is the whole persisted snapshot.
type State struct {
	SavedAtUtc time.Time                 `json:"SavedAtUtc"`
	Locations  map[string]*LocationState `json:"Locations"`
	// BreakOpenSinceUtc is when the current break-open began, and BreakOpenLastAlertUtc when we
	// last said so. Same repeat rule as a location.
	BreakOpenSinceUtc     *time.Time `json:"BreakOpenSinceUtc,omitempty"`
	BreakOpenLastAlertUtc *time.Time `json:"BreakOpenLastAlertUtc,omitempty"`
	BreakOpenActive       bool       `json:"BreakOpenActive"`
}

// NewState returns an empty state.
func NewState() *State {
	return &State{Locations: make(map[string]*LocationState)}
}

// stateKey normalizes a location name. C# keys this map case-insensitively; Go maps are not,
// so the normalization has to be explicit or a rename that only changes case silently resets
// a location's hysteresis.
func stateKey(name string) string { return strings.ToLower(name) }

// Get returns the state for a location, if we have seen it.
func (s *State) Get(name string) (*LocationState, bool) {
	state, ok := s.Locations[stateKey(name)]
	return state, ok
}

func (s *State) getOrAdd(name string) *LocationState {
	key := stateKey(name)
	if state, ok := s.Locations[key]; ok {
		return state
	}
	state := newLocationState()
	s.Locations[key] = state
	return state
}

// Clone deep-copies the state so an evaluation can be discarded wholesale - which is exactly
// what the break-open rail does to freeze the hysteresis counters.
func (s *State) Clone() *State {
	out := &State{
		SavedAtUtc:            s.SavedAtUtc,
		Locations:             make(map[string]*LocationState, len(s.Locations)),
		BreakOpenSinceUtc:     copyTime(s.BreakOpenSinceUtc),
		BreakOpenLastAlertUtc: copyTime(s.BreakOpenLastAlertUtc),
		BreakOpenActive:       s.BreakOpenActive,
	}
	for key, location := range s.Locations {
		out.Locations[key] = location.clone()
	}
	return out
}

// Prune drops locations that are no longer configured, so the state file does not accumulate
// every location name that ever existed.
func (s *State) Prune(configured []config.Location) {
	keep := make(map[string]bool, len(configured))
	for _, location := range configured {
		keep[stateKey(location.Name)] = true
	}
	for key := range s.Locations {
		if !keep[key] {
			delete(s.Locations, key)
		}
	}
}
