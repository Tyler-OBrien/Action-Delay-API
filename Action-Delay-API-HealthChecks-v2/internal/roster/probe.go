package roster

import "action-delay-api-healthchecks/v2/internal/config"

// FamilyProbe is one address family's raw result for one cycle, before hysteresis.
type FamilyProbe struct {
	Family config.NetType
	Up     bool
	// WonBy names the target that won the race. Empty when the family is down.
	WonBy string
	// Error carries every target's failure, joined. Empty when the family is up.
	Error string
}

// LocationProbe is one location's raw results. A family is nil when it was not probed,
// which is what a hard NetType override produces - and is distinct from probed-and-down.
type LocationProbe struct {
	Location config.Location
	IPv4     *FamilyProbe
	IPv6     *FamilyProbe
}

// AllProbedFamiliesDown reports whether every family we actually probed failed.
func (p LocationProbe) AllProbedFamiliesDown() bool {
	return (p.IPv4 == nil || !p.IPv4.Up) && (p.IPv6 == nil || !p.IPv6.Up)
}
