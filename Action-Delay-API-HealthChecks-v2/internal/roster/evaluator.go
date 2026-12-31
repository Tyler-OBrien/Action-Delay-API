package roster

import (
	"fmt"
	"strings"
	"time"

	"action-delay-api-healthchecks/v2/internal/config"
)

// Result is one cycle's outcome.
type Result struct {
	State       *State
	Response    *Response
	Transitions []Transition
	BreakOpen   bool
}

// Evaluator turns probe results into the roster to serve.
//
// It is pure: probe results plus the previous state in, new state plus roster out, no I/O.
// That is what makes the policy table, the hysteresis and the break-open rail testable
// without a NATS server.
type Evaluator struct {
	cfg *config.Config
	now func() time.Time
}

// NewEvaluator builds an evaluator. now may be nil, in which case time.Now is used.
func NewEvaluator(cfg *config.Config, now func() time.Time) *Evaluator {
	if now == nil {
		now = time.Now
	}
	return &Evaluator{cfg: cfg, now: now}
}

// Decide is the policy table: given a location's config and the debounced per-family
// verdicts, what do we advertise and is the location usable at all?
//
// A nil family verdict means the family was not probed, and is treated as not up.
func Decide(location config.Location, v4Up, v6Up *bool) (disabled bool, advertised *config.NetType) {
	// A hard config override is exactly that: only that family counts, and we never widen to
	// the other one even when it is healthy.
	if location.NetType != nil && *location.NetType == config.NetIPv4 {
		return !isUp(v4Up), location.NetType
	}
	if location.NetType != nil && *location.NetType == config.NetIPv6 {
		return !isUp(v6Up), location.NetType
	}

	up4, up6 := isUp(v4Up), isUp(v6Up)
	if !up4 && !up6 {
		return true, location.NetType
	}

	switch location.EffectivePolicy() {
	case config.PolicyV6PreferredFallback:
		return false, preferred(up6, config.NetIPv6, config.NetIPv4)
	case config.PolicyV4PreferredFallback:
		return false, preferred(up4, config.NetIPv4, config.NetIPv6)
	default:
		// Auto: only narrow when a family is actually dead, otherwise leave config alone.
		if up4 && up6 {
			return false, location.NetType
		}
		return false, preferred(up4, config.NetIPv4, config.NetIPv6)
	}
}

func isUp(value *bool) bool { return value != nil && *value }

// expectedCanonical is the state this location sits in when everything it probes is healthy.
// Anything else is a real degradation.
//
// This is what separates "advertising one family because the operator configured it" from
// "...because the other one died". Deriving it from Decide rather than restating the policy
// table keeps the two from ever drifting apart.
func expectedCanonical(location config.Location) string {
	up := true
	disabled, advertised := Decide(location, &up, &up)
	return canonicalFor(disabled, advertised)
}

func preferred(take bool, whenTrue, whenFalse config.NetType) *config.NetType {
	choice := whenFalse
	if take {
		choice = whenTrue
	}
	return &choice
}

// Evaluate runs one cycle.
//
// suppressAlerts silences Slack without changing any state, so a cold start does not page
// about a fleet it has only just started watching.
func (e *Evaluator) Evaluate(previous *State, probes []LocationProbe, natsConnected, suppressAlerts bool) Result {
	now := e.now().UTC()
	candidate := previous.Clone()
	escalateAfter := time.Duration(e.cfg.Roster.EscalateAfterMinutes) * time.Minute
	var transitions []Transition

	enabledInConfig := 0
	for _, location := range e.cfg.Locations {
		if !location.Disabled {
			enabledInConfig++
		}
	}

	type verdict struct {
		disabled   bool
		advertised *config.NetType
	}
	verdicts := make(map[string]verdict, len(probes))
	probesByName := make(map[string]LocationProbe, len(probes))

	for _, probe := range probes {
		key := stateKey(probe.Location.Name)
		probesByName[key] = probe

		state := candidate.getOrAdd(probe.Location.Name)
		state.noteProbe(probe, now)
		restarting := state.restarting(now)
		e.applyFamily(&state.IPv4, probe.IPv4, now, restarting)
		e.applyFamily(&state.IPv6, probe.IPv6, now, restarting)

		// Decide from the debounced state, not the raw probe - that is what hysteresis is for.
		disabled, advertised := Decide(probe.Location, familyVerdict(probe.IPv4, state.IPv4), familyVerdict(probe.IPv6, state.IPv6))
		verdicts[key] = verdict{disabled: disabled, advertised: advertised}
	}

	wouldDisable := 0
	for key, v := range verdicts {
		// A planned absence says nothing about whether the fault is ours.
		if v.disabled && !candidate.Locations[key].restarting(now) {
			wouldDisable++
		}
	}

	if reason := e.breakOpenReason(natsConnected, wouldDisable, enabledInConfig); reason != "" {
		return e.brokenOpen(previous, now, reason, wouldDisable, enabledInConfig, suppressAlerts)
	}

	if previous.BreakOpenActive && !suppressAlerts {
		transitions = append(transitions, Transition{
			Kind:     KindBreakOpenClear,
			Location: e.cfg.LocationName,
			Affected: enabledInConfig - wouldDisable,
			Total:    enabledInConfig,
		})
	}
	candidate.BreakOpenActive = false
	candidate.BreakOpenSinceUtc = nil
	candidate.BreakOpenLastAlertUtc = nil

	entries := make([]LocationEntry, 0, len(e.cfg.Locations))
	var downNames, pinnedNames, restartingNames []string

	for _, location := range e.cfg.Locations {
		entry := entryFromConfig(location)
		key := stateKey(location.Name)

		v, probed := verdicts[key]
		if location.Disabled || !probed {
			// Quick-disabled in config, or simply not probed: passed through untouched so
			// consumers still see it, with no diagnostics to imply we measured anything.
			entries = append(entries, entry)
			continue
		}

		state := candidate.getOrAdd(location.Name)
		probe := probesByName[key]
		restarting := state.restarting(now)
		if restarting {
			v.disabled = true
		}

		changed := state.Disabled != v.disabled || !sameNetType(state.AdvertisedNetType, v.advertised)
		previousSince := state.SinceUtc
		if changed || state.SinceUtc == nil {
			since := now
			state.SinceUtc = &since
		}
		// Report how long the *previous* state lasted. The C# original read SinceUtc after
		// resetting it, so every recovery message claimed an age of zero.
		duration := time.Duration(0)
		if previousSince != nil {
			duration = now.Sub(*previousSince)
		}

		state.Disabled = v.disabled
		state.AdvertisedNetType = v.advertised

		entry.Disabled = v.disabled
		entry.NetType = v.advertised

		canonical := canonicalFor(v.disabled, v.advertised)
		expected := expectedCanonical(location)

		switch {
		case restarting:
			// Announced, so nobody has to be told. If it isn't back when the window ends, the usual
			// alert follows.
		case state.AlertedState != canonical:
			if transition := buildTransition(location, state, canonical, expected, probe, duration); transition != nil && !suppressAlerts {
				transitions = append(transitions, *transition)
				// Only an alert we actually sent resets the repeat clock. Advancing it while
				// suppressed would buy silence we never paid for.
				state.LastAlertUtc = &now
			}
			// AlertedState advances regardless of suppression, so nothing replays later.
			state.AlertedState = canonical

		case canonical != expected && shouldRepeat(state.LastAlertUtc, now, escalateAfter):
			// Still not in its configured state. Said again every interval until it is, because
			// a location nobody is told about twice is a location that stays dead.
			if !suppressAlerts {
				if transition := buildTransition(location, state, canonical, expected, probe, duration); transition != nil {
					transition.Repeat = true
					transitions = append(transitions, *transition)
					state.LastAlertUtc = &now
				}
			}
		}

		entry.Diagnostics = &Diagnostics{
			Health:            healthFor(v.disabled, canonical, expected),
			Policy:            string(location.EffectivePolicy()),
			ConfiguredNetType: location.NetType,
			SinceUtc:          state.SinceUtc,
			IPv4:              familyDiagnostics(probe.IPv4, state.IPv4),
			IPv6:              familyDiagnostics(probe.IPv6, state.IPv6),
		}

		if restarting {
			entry.Diagnostics.Health = HealthRestarting
			restartingNames = append(restartingNames, location.Name)
		} else if v.disabled {
			downNames = append(downNames, location.Name)
		} else if canonical != expected {
			// Narrowed by health. A location pinned by config is running as intended and is
			// not a degradation - counting it as one made the whole fleet permanently
			// "Degraded" and produced an hourly reminder about a healthy roster.
			pinnedNames = append(pinnedNames, location.Name)
		}

		entries = append(entries, entry)
	}

	// Locations that left the config keep no state; otherwise the file accumulates every
	// name that ever existed.
	candidate.Prune(e.cfg.Locations)
	candidate.SavedAtUtc = now

	degraded := len(downNames) > 0 || len(pinnedNames) > 0 || len(restartingNames) > 0

	status, reason := StatusHealthy, ""
	if degraded {
		status = StatusDegraded
		reason = fmt.Sprintf("%d location(s) removed, %d pinned to a single family.", len(downNames), len(pinnedNames))
		if len(restartingNames) > 0 {
			reason = fmt.Sprintf("%d location(s) removed, %d restarting, %d pinned to a single family.", len(downNames), len(restartingNames), len(pinnedNames))
		}
	}

	enabled := 0
	for _, entry := range entries {
		if !entry.Disabled {
			enabled++
		}
	}

	return Result{
		State:       candidate,
		Transitions: transitions,
		Response: &Response{
			GeneratedAtUtc:       now,
			Producer:             e.cfg.LocationName,
			CycleIntervalSeconds: e.cfg.Roster.CheckIntervalSeconds,
			Status:               status,
			StatusReason:         optionalString(reason),
			TotalConfigured:      len(entries),
			EnabledCount:         enabled,
			Locations:            entries,
		},
	}
}

// breakOpenReason returns a non-empty reason when the fault looks local rather than remote.
func (e *Evaluator) breakOpenReason(natsConnected bool, wouldDisable, enabledCount int) string {
	if !natsConnected {
		return "the local NATS connection is not open"
	}
	if enabledCount > 0 && float64(wouldDisable) > float64(enabledCount)*e.cfg.Roster.BreakOpenFraction {
		return fmt.Sprintf("%d/%d locations failing every probed family (over %.0f%%)",
			wouldDisable, enabledCount, e.cfg.Roster.BreakOpenFraction*100)
	}
	return ""
}

func (e *Evaluator) brokenOpen(previous *State, now time.Time, reason string, wouldDisable, enabledCount int, suppressAlerts bool) Result {
	// Freeze every counter by discarding the evaluated candidate. If they kept advancing
	// through a NATS outage they would all cross the threshold while we were broken open,
	// and the whole fleet would drop the moment the rail cleared.
	frozen := previous.Clone()
	frozen.BreakOpenActive = true

	if frozen.BreakOpenSinceUtc == nil {
		frozen.BreakOpenSinceUtc = &now
	}
	duration := now.Sub(*frozen.BreakOpenSinceUtc)
	escalateAfter := time.Duration(e.cfg.Roster.EscalateAfterMinutes) * time.Minute

	var transitions []Transition
	// Same rule as a location: nil means we have never said it, so a rail that tripped during
	// the cold-start quiet window announces on the first cycle that may speak rather than
	// waiting out an interval. After that it repeats until it clears.
	if !suppressAlerts && shouldRepeat(previous.BreakOpenLastAlertUtc, now, escalateAfter) {
		frozen.BreakOpenLastAlertUtc = &now
		transitions = append(transitions, Transition{
			Kind:     KindBreakOpen,
			Location: e.cfg.LocationName,
			Detail:   reason,
			Duration: duration,
			Repeat:   previous.BreakOpenLastAlertUtc != nil,
			Affected: wouldDisable,
			Total:    enabledCount,
		})
	}

	return Result{
		State:       frozen,
		Response:    BuildFromConfig(e.cfg, now, StatusBrokenOpen, reason),
		Transitions: transitions,
		BreakOpen:   true,
	}
}

// applyFamily folds one raw probe into the debounced family state.
//
// Up starts true and needs FailuresToDisable consecutive failures to fall; recovery needs
// SuccessesToEnable, deliberately more, because re-admitting a flapping location is the more
// expensive direction for Core.
//
// While a location restarts, failures are counted but don't take the family down: when it is back it
// is used again at once, and when it isn't back in time it is down at once.
func (e *Evaluator) applyFamily(state *FamilyState, probe *FamilyProbe, now time.Time, restarting bool) {
	if probe == nil {
		return
	}
	state.LastError = optionalString(probe.Error)
	state.WonBy = optionalString(probe.WonBy)

	if probe.Up {
		state.ConsecutiveFailures = 0
		state.ConsecutiveSuccess++
		state.LastSuccessUtc = &now
		if !state.Up && state.ConsecutiveSuccess >= e.cfg.Roster.SuccessesToEnable {
			state.Up = true
		}
		return
	}

	state.ConsecutiveSuccess = 0
	state.ConsecutiveFailures++
	if state.Up && !restarting && state.ConsecutiveFailures >= e.cfg.Roster.FailuresToDisable {
		state.Up = false
	}
}

// familyVerdict returns the debounced verdict, or nil when the family was not probed.
func familyVerdict(probe *FamilyProbe, state FamilyState) *bool {
	if probe == nil {
		return nil
	}
	up := state.Up
	return &up
}

func familyDiagnostics(probe *FamilyProbe, state FamilyState) *FamilyDiagnostics {
	if probe == nil {
		return nil
	}
	return &FamilyDiagnostics{
		Up:                  state.Up,
		ConsecutiveFailures: state.ConsecutiveFailures,
		WonBy:               state.WonBy,
		LastError:           state.LastError,
	}
}

// buildTransition returns nil when the change is not worth saying out loud - notably reaching
// the configured norm from an unknown state, which is what every location does on a cold start
// or when it is newly added to config.
//
// expected is the canonical state this location sits in when healthy. Comparing against it
// rather than against CanonicalOk is what stops a config pin, or a policy's preferred family,
// from being reported as the other family having failed.
func buildTransition(location config.Location, state *LocationState, canonical, expected string, probe LocationProbe, duration time.Duration) *Transition {
	base := Transition{
		Location:          location.Label(),
		Policy:            location.EffectivePolicy(),
		AdvertisedNetType: state.AdvertisedNetType,
		Duration:          duration,
	}

	switch {
	case canonical == CanonicalDown:
		base.Kind = KindNodeDown
		base.ConfigPinned = location.NetType != nil
		base.Detail = describeFailures(probe)
		return &base

	case state.AlertedState == CanonicalDown:
		base.Kind = KindNodeRecovered
		return &base

	case canonical == expected:
		// Back to how it is configured to run. Only news if we had previously said otherwise.
		if state.AlertedState == "" {
			return nil
		}
		base.Kind = KindFamilyRecovered
		base.Family = recoveredFamily(state.AlertedState)
		return &base

	default:
		base.Kind = KindFamilyDown
		down := config.NetIPv6
		if canonical == CanonicalV6Only {
			down = config.NetIPv4
		}
		base.Family = &down
		if down == config.NetIPv6 && probe.IPv6 != nil {
			base.Detail = probe.IPv6.Error
		} else if down == config.NetIPv4 && probe.IPv4 != nil {
			base.Detail = probe.IPv4.Error
		}
		return &base
	}
}

// recoveredFamily is the family that came back, inferred from the one we had been advertising
// alone. Nil when we were not advertising a single family.
func recoveredFamily(alerted string) *config.NetType {
	switch alerted {
	case CanonicalV4Only:
		family := config.NetIPv6
		return &family
	case CanonicalV6Only:
		family := config.NetIPv4
		return &family
	default:
		return nil
	}
}

func describeFailures(probe LocationProbe) string {
	var parts []string
	if probe.IPv4 != nil && !probe.IPv4.Up {
		parts = append(parts, "v4: "+probe.IPv4.Error)
	}
	if probe.IPv6 != nil && !probe.IPv6.Up {
		parts = append(parts, "v6: "+probe.IPv6.Error)
	}
	return strings.Join(parts, ". ")
}

// healthFor collapses the canonical state into the verdict consumers act on. Anything matching
// the configured norm is ok, however narrow that norm is.
func healthFor(disabled bool, canonical, expected string) string {
	switch {
	case disabled:
		return HealthDown
	case canonical != expected:
		return HealthDegraded
	default:
		return HealthOk
	}
}

// shouldRepeat reports whether enough time has passed to say something again. A nil last means
// we have never said it, which is always due.
func shouldRepeat(last *time.Time, now time.Time, every time.Duration) bool {
	return last == nil || now.Sub(*last) >= every
}

func sameNetType(a, b *config.NetType) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}
