package roster

import (
	"time"

	"action-delay-api-healthchecks/v2/internal/config"
)

// Kind is what happened. The evaluator emits explicit transitions and the alerter renders
// them, so deciding what changed and deciding how to say it stay separate concerns.
type Kind string

const (
	KindNodeDown        Kind = "NodeDown"
	KindNodeRecovered   Kind = "NodeRecovered"
	KindFamilyDown      Kind = "FamilyDown"
	KindFamilyRecovered Kind = "FamilyRecovered"
	KindBreakOpen       Kind = "BreakOpen"
	KindBreakOpenClear  Kind = "BreakOpenCleared"
)

// Transition is one thing worth saying out loud. It never reaches the wire.
type Transition struct {
	Kind     Kind
	Location string
	// Family is the family that went down or came back, for the family-level kinds.
	Family            *config.NetType
	AdvertisedNetType *config.NetType
	Detail            string
	Duration          time.Duration
	// Repeat marks a re-announcement of a state that has not changed. The Kind stays the same
	// so a summary groups repeats with fresh reports; only the wording differs.
	Repeat bool
	// ConfigPinned marks a location that a hard NetType override kept from falling back.
	ConfigPinned bool
	Policy       config.Policy
	// Affected and Total describe the break-open rail.
	Affected int
	Total    int
}
