package roster_test

import (
	"fmt"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"action-delay-api-healthchecks/v2/internal/config"
	"action-delay-api-healthchecks/v2/internal/roster"
)

var frozenNow = time.Date(2026, 7, 25, 12, 0, 0, 0, time.UTC)

func testConfig(locations ...config.Location) *config.Config {
	return &config.Config{
		LocationName: "PDX",
		Roster: config.Roster{
			CheckIntervalSeconds: 30,
			FailuresToDisable:    4,
			SuccessesToEnable:    6,
			BreakOpenFraction:    0.80,
			EscalateAfterMinutes: 60,
		},
		Locations: locations,
	}
}

// probeFor builds a raw probe result. A nil family means "not probed".
func probeFor(location config.Location, v4Up, v6Up *bool) roster.LocationProbe {
	probe := roster.LocationProbe{Location: location}
	if v4Up != nil {
		probe.IPv4 = &roster.FamilyProbe{Family: config.NetIPv4, Up: *v4Up}
		if !*v4Up {
			probe.IPv4.Error = "tyler: v4 boom"
		} else {
			probe.IPv4.WonBy = "tyler"
		}
	}
	if v6Up != nil {
		probe.IPv6 = &roster.FamilyProbe{Family: config.NetIPv6, Up: *v6Up}
		if !*v6Up {
			probe.IPv6.Error = "tyler: v6 boom"
		} else {
			probe.IPv6.WonBy = "tyler"
		}
	}
	return probe
}

// runCycles drives n identical cycles through the evaluator, threading state forward.
func runCycles(t *testing.T, cfg *config.Config, n int, probes []roster.LocationProbe) roster.Result {
	t.Helper()
	evaluator := roster.NewEvaluator(cfg, func() time.Time { return frozenNow })

	state := roster.NewState()
	var result roster.Result
	for i := 0; i < n; i++ {
		result = evaluator.Evaluate(state, probes, true, false)
		state = result.State
	}
	return result
}

func entryFor(t *testing.T, result roster.Result, name string) roster.LocationEntry {
	t.Helper()
	for _, entry := range result.Response.Locations {
		if entry.Name == name {
			return entry
		}
	}
	t.Fatalf("no entry for %s", name)
	return roster.LocationEntry{}
}

func TestDecide_FollowsThePolicyTable(t *testing.T) {
	up, down := true, false

	tests := []struct {
		name         string
		policy       config.Policy
		v4, v6       *bool
		wantDisabled bool
		wantNetType  *config.NetType
	}{
		{"auto, both up, stays unconstrained", config.PolicyAuto, &up, &up, false, nil},
		{"auto, v6 dead, pins to v4", config.PolicyAuto, &up, &down, false, netPtr(config.NetIPv4)},
		{"auto, v4 dead, pins to v6", config.PolicyAuto, &down, &up, false, netPtr(config.NetIPv6)},
		{"auto, both dead, disables", config.PolicyAuto, &down, &down, true, nil},

		{"v6 preferred, both up, still prefers v6", config.PolicyV6PreferredFallback, &up, &up, false, netPtr(config.NetIPv6)},
		{"v6 preferred, v6 dead, falls back to v4", config.PolicyV6PreferredFallback, &up, &down, false, netPtr(config.NetIPv4)},
		{"v6 preferred, v4 dead, keeps v6", config.PolicyV6PreferredFallback, &down, &up, false, netPtr(config.NetIPv6)},
		{"v6 preferred, both dead, disables", config.PolicyV6PreferredFallback, &down, &down, true, nil},

		{"v4 preferred, both up, still prefers v4", config.PolicyV4PreferredFallback, &up, &up, false, netPtr(config.NetIPv4)},
		{"v4 preferred, v4 dead, falls back to v6", config.PolicyV4PreferredFallback, &down, &up, false, netPtr(config.NetIPv6)},
		{"v4 preferred, both dead, disables", config.PolicyV4PreferredFallback, &down, &down, true, nil},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			disabled, advertised := roster.Decide(config.Location{Name: "X", Policy: tt.policy}, tt.v4, tt.v6)

			assert.Equal(t, tt.wantDisabled, disabled)
			if tt.wantNetType == nil {
				assert.Nil(t, advertised)
			} else {
				require.NotNil(t, advertised)
				assert.Equal(t, *tt.wantNetType, *advertised)
			}
		})
	}
}

func TestDecide_HardOverrideIsNeverWidened(t *testing.T) {
	up, down := true, false

	tests := []struct {
		name         string
		override     config.NetType
		v4, v6       *bool
		wantDisabled bool
	}{
		{"pinned v4, v4 up", config.NetIPv4, &up, nil, false},
		{"pinned v4, v4 down", config.NetIPv4, &down, nil, true},
		{"pinned v6, v6 up", config.NetIPv6, nil, &up, false},
		{"pinned v6, v6 down", config.NetIPv6, nil, &down, true},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			location := config.Location{Name: "HKG", NetType: netPtr(tt.override)}
			disabled, advertised := roster.Decide(location, tt.v4, tt.v6)

			assert.Equal(t, tt.wantDisabled, disabled)
			require.NotNil(t, advertised)
			assert.Equal(t, tt.override, *advertised, "the override family is always what we advertise")
		})
	}

	t.Run("a healthy other family does not rescue a pinned location", func(t *testing.T) {
		// The whole point of the override: if IPv4 is pinned and IPv4 dies, we take the
		// location out rather than quietly serving it over IPv6.
		disabled, advertised := roster.Decide(
			config.Location{Name: "HKG", NetType: netPtr(config.NetIPv4)}, &down, &up)

		assert.True(t, disabled)
		assert.Equal(t, config.NetIPv4, *advertised)
	})
}

func TestDecide_UnprobedFamilyCountsAsDown(t *testing.T) {
	up := true
	disabled, advertised := roster.Decide(config.Location{Name: "X"}, &up, nil)

	assert.False(t, disabled)
	require.NotNil(t, advertised)
	assert.Equal(t, config.NetIPv4, *advertised)
}

func TestHysteresis_TakesExactlyFourFailuresToPinAFamily(t *testing.T) {
	up, down := true, false
	location := config.Location{Name: "LIS"}
	cfg := testConfig(location)
	probes := []roster.LocationProbe{probeFor(location, &up, &down)}

	for _, cycles := range []int{1, 2, 3} {
		t.Run(fmt.Sprintf("%d cycles is not enough", cycles), func(t *testing.T) {
			entry := entryFor(t, runCycles(t, cfg, cycles, probes), "LIS")
			assert.Nil(t, entry.NetType, "still dual-stack")
		})
	}

	t.Run("the fourth failure pins it", func(t *testing.T) {
		entry := entryFor(t, runCycles(t, cfg, 4, probes), "LIS")
		require.NotNil(t, entry.NetType)
		assert.Equal(t, config.NetIPv4, *entry.NetType)
		assert.False(t, entry.Disabled)
	})
}

func TestHysteresis_TakesExactlySixSuccessesToUnpin(t *testing.T) {
	up, down := true, false
	location := config.Location{Name: "LIS"}
	cfg := testConfig(location)
	evaluator := roster.NewEvaluator(cfg, func() time.Time { return frozenNow })

	state := roster.NewState()
	failing := []roster.LocationProbe{probeFor(location, &up, &down)}
	for i := 0; i < 4; i++ {
		state = evaluator.Evaluate(state, failing, true, false).State
	}

	healthy := []roster.LocationProbe{probeFor(location, &up, &up)}
	for i := 1; i <= 5; i++ {
		result := evaluator.Evaluate(state, healthy, true, false)
		state = result.State
		require.NotNil(t, entryFor(t, result, "LIS").NetType, "%d successes must not be enough", i)
	}

	result := evaluator.Evaluate(state, healthy, true, false)
	assert.Nil(t, entryFor(t, result, "LIS").NetType, "the sixth success un-pins it")
}

func TestBothFamiliesDown_DisablesTheLocation(t *testing.T) {
	up, down := true, false

	// Nine healthy peers keep the break-open rail from tripping on a single failure.
	locations := []config.Location{{Name: "LIS"}}
	probes := []roster.LocationProbe{probeFor(config.Location{Name: "LIS"}, &down, &down)}
	for i := 0; i < 9; i++ {
		peer := config.Location{Name: fmt.Sprintf("PEER%d", i)}
		locations = append(locations, peer)
		probes = append(probes, probeFor(peer, &up, &up))
	}

	result := runCycles(t, testConfig(locations...), 4, probes)

	entry := entryFor(t, result, "LIS")
	assert.True(t, entry.Disabled)
	assert.Equal(t, 9, result.Response.EnabledCount)
	assert.Equal(t, 10, result.Response.TotalConfigured)
	assert.Equal(t, roster.StatusDegraded, result.Response.Status)
}

func TestConfigDisabledLocation_IsServedThroughAndNeverProbed(t *testing.T) {
	up := true
	live := config.Location{Name: "LIS"}
	cfg := testConfig(live, config.Location{Name: "CDG", Disabled: true})

	result := runCycles(t, cfg, 1, []roster.LocationProbe{probeFor(live, &up, &up)})

	cdg := entryFor(t, result, "CDG")
	assert.True(t, cdg.Disabled)
	assert.Nil(t, cdg.Diagnostics, "we never measured it, so we claim nothing about it")
	assert.Equal(t, 2, result.Response.TotalConfigured)
	assert.Equal(t, 1, result.Response.EnabledCount)
}

func TestBreakOpen_ServesTheConfiguredRosterVerbatim(t *testing.T) {
	down := false
	locations := []config.Location{
		{Name: "LIS"},
		{Name: "AMS", NetType: netPtr(config.NetIPv6)},
	}
	probes := []roster.LocationProbe{
		probeFor(locations[0], &down, &down),
		probeFor(locations[1], nil, &down),
	}

	result := runCycles(t, testConfig(locations...), 4, probes)

	require.True(t, result.BreakOpen)
	assert.Equal(t, roster.StatusBrokenOpen, result.Response.Status)
	require.NotNil(t, result.Response.StatusReason)
	assert.Contains(t, *result.Response.StatusReason, "over 80%")

	for _, entry := range result.Response.Locations {
		assert.False(t, entry.Disabled, "%s must be served exactly as configured", entry.Name)
		assert.Nil(t, entry.Diagnostics)
	}
	require.NotNil(t, entryFor(t, result, "AMS").NetType)
	assert.Equal(t, config.NetIPv6, *entryFor(t, result, "AMS").NetType, "the configured override survives")
}

func TestBreakOpen_FreezesHysteresisCounters(t *testing.T) {
	// The half that is easy to miss. If counters kept advancing through a ten-minute NATS
	// outage they would all cross the threshold while broken open, and the entire fleet would
	// disable the instant the rail cleared.
	down := false
	locations := []config.Location{{Name: "LIS"}, {Name: "AMS"}, {Name: "CDG"}}
	probes := make([]roster.LocationProbe, 0, len(locations))
	for _, location := range locations {
		probes = append(probes, probeFor(location, &down, &down))
	}

	result := runCycles(t, testConfig(locations...), 10, probes)
	require.True(t, result.BreakOpen)

	for _, location := range locations {
		state, ok := result.State.Get(location.Name)
		require.True(t, ok)
		assert.Equal(t, 3, state.IPv4.ConsecutiveFailures,
			"%s stopped advancing at 3 - one short of the threshold", location.Name)
		assert.True(t, state.IPv4.Up, "%s was never allowed to flip down", location.Name)
	}
}

func TestBreakOpen_TripsImmediatelyWhenNATSIsDisconnected(t *testing.T) {
	up := true
	location := config.Location{Name: "LIS"}
	evaluator := roster.NewEvaluator(testConfig(location), func() time.Time { return frozenNow })

	result := evaluator.Evaluate(roster.NewState(), []roster.LocationProbe{probeFor(location, &up, &up)}, false, false)

	require.True(t, result.BreakOpen)
	require.NotNil(t, result.Response.StatusReason)
	assert.Contains(t, *result.Response.StatusReason, "local NATS connection is not open")
}

func TestBreakOpen_DoesNotTripWhenOnlyOneFamilyFailsFleetWide(t *testing.T) {
	// A global IPv6 outage is a real condition to report, not a reason to distrust ourselves:
	// every location is still reachable, just over one family.
	up, down := true, false
	var locations []config.Location
	var probes []roster.LocationProbe
	for i := 0; i < 5; i++ {
		location := config.Location{Name: fmt.Sprintf("LOC%d", i)}
		locations = append(locations, location)
		probes = append(probes, probeFor(location, &up, &down))
	}

	result := runCycles(t, testConfig(locations...), 4, probes)

	require.False(t, result.BreakOpen)
	assert.Equal(t, 5, result.Response.EnabledCount)
	for _, entry := range result.Response.Locations {
		require.NotNil(t, entry.NetType)
		assert.Equal(t, config.NetIPv4, *entry.NetType)
	}
}

func TestBreakOpen_SmallRosterCannotDisableItsOnlyLocation(t *testing.T) {
	// Documenting a consequence of the rail being a fraction: with one location, losing it is
	// 100% of the fleet, which is indistinguishable from this host being broken. Harmless at
	// the real fleet size, surprising if you test with a single location.
	down := false
	location := config.Location{Name: "LIS"}

	result := runCycles(t, testConfig(location), 4, []roster.LocationProbe{probeFor(location, &down, &down)})

	assert.True(t, result.BreakOpen)
	assert.False(t, entryFor(t, result, "LIS").Disabled)
}

func TestTransitions_ColdStartHealthyEmitsNothing(t *testing.T) {
	// Reaching a healthy state from an unknown one is what every location does on a cold
	// start, or when it is newly added to config. It is not news.
	up := true
	location := config.Location{Name: "LIS"}
	evaluator := roster.NewEvaluator(testConfig(location), func() time.Time { return frozenNow })

	result := evaluator.Evaluate(roster.NewState(), []roster.LocationProbe{probeFor(location, &up, &up)}, true, false)

	assert.Empty(t, result.Transitions)
}

func TestTransitions_ConfigPinnedLocationDoesNotReportTheOtherFamilyAsDown(t *testing.T) {
	// A hard override means the other family is unused by configuration, not broken.
	up := true
	location := config.Location{Name: "HKG", NetType: netPtr(config.NetIPv4)}
	evaluator := roster.NewEvaluator(testConfig(location), func() time.Time { return frozenNow })

	result := evaluator.Evaluate(roster.NewState(), []roster.LocationProbe{probeFor(location, &up, nil)}, true, false)

	assert.Empty(t, result.Transitions)
	state, ok := result.State.Get("HKG")
	require.True(t, ok)
	assert.Equal(t, roster.CanonicalV4Only, state.AlertedState)
}

func TestTransitions_FamilyDownIsAnnouncedOnceNotEveryCycle(t *testing.T) {
	up, down := true, false
	location := config.Location{Name: "LIS"}
	cfg := testConfig(location)
	evaluator := roster.NewEvaluator(cfg, func() time.Time { return frozenNow })

	probes := []roster.LocationProbe{probeFor(location, &up, &down)}
	state := roster.NewState()
	announced := 0
	for i := 0; i < 8; i++ {
		result := evaluator.Evaluate(state, probes, true, false)
		state = result.State
		for _, transition := range result.Transitions {
			if transition.Kind == roster.KindFamilyDown {
				announced++
				assert.Equal(t, config.NetIPv6, *transition.Family)
				assert.Contains(t, transition.Detail, "v6 boom")
			}
		}
	}

	assert.Equal(t, 1, announced)
}

func TestTransitions_SuppressedAlertsStillAdvanceStateSoNothingReplays(t *testing.T) {
	up, down := true, false
	location := config.Location{Name: "LIS"}
	cfg := testConfig(location)
	evaluator := roster.NewEvaluator(cfg, func() time.Time { return frozenNow })

	probes := []roster.LocationProbe{probeFor(location, &up, &down)}
	state := roster.NewState()
	for i := 0; i < 4; i++ {
		result := evaluator.Evaluate(state, probes, true, true) // suppressed
		state = result.State
		assert.Empty(t, result.Transitions)
	}

	// Alerting resumes. The change itself does not replay - what comes out is a repeat, which
	// is right: we advanced AlertedState without anyone actually being told.
	result := evaluator.Evaluate(state, probes, true, false)
	require.Len(t, result.Transitions, 1)
	assert.True(t, result.Transitions[0].Repeat, "a repeat, not a replayed announcement")

	// And it then respects the interval like any other repeat.
	assert.Empty(t, evaluator.Evaluate(result.State, probes, true, false).Transitions)
}

func TestTransitions_NodeDownThenRecovered(t *testing.T) {
	up, down := true, false
	target := config.Location{Name: "LIS"}

	locations := []config.Location{target}
	failing := []roster.LocationProbe{probeFor(target, &down, &down)}
	healthy := []roster.LocationProbe{probeFor(target, &up, &up)}
	for i := 0; i < 9; i++ {
		peer := config.Location{Name: fmt.Sprintf("PEER%d", i)}
		locations = append(locations, peer)
		failing = append(failing, probeFor(peer, &up, &up))
		healthy = append(healthy, probeFor(peer, &up, &up))
	}

	evaluator := roster.NewEvaluator(testConfig(locations...), func() time.Time { return frozenNow })
	state := roster.NewState()

	var sawDown bool
	for i := 0; i < 4; i++ {
		result := evaluator.Evaluate(state, failing, true, false)
		state = result.State
		for _, transition := range result.Transitions {
			if transition.Kind == roster.KindNodeDown {
				sawDown = true
				assert.Equal(t, "LIS", transition.Location)
				assert.False(t, transition.ConfigPinned)
				assert.Contains(t, transition.Detail, "v4: tyler: v4 boom")
				assert.Contains(t, transition.Detail, "v6: tyler: v6 boom")
			}
		}
	}
	require.True(t, sawDown, "the node must be announced as down")

	var sawRecovered bool
	for i := 0; i < 6; i++ {
		result := evaluator.Evaluate(state, healthy, true, false)
		state = result.State
		for _, transition := range result.Transitions {
			if transition.Kind == roster.KindNodeRecovered {
				sawRecovered = true
				assert.Equal(t, "LIS", transition.Location)
			}
		}
	}
	assert.True(t, sawRecovered, "the node must be announced as recovered")
}

func TestTransitions_RecoveryReportsHowLongTheOutageLasted(t *testing.T) {
	// The C# original read SinceUtc after resetting it, so every recovery claimed an age of
	// zero. Ported deliberately fixed.
	up, down := true, false
	target := config.Location{Name: "LIS"}

	locations := []config.Location{target}
	failing := []roster.LocationProbe{probeFor(target, &down, &down)}
	healthy := []roster.LocationProbe{probeFor(target, &up, &up)}
	for i := 0; i < 9; i++ {
		peer := config.Location{Name: fmt.Sprintf("PEER%d", i)}
		locations = append(locations, peer)
		failing = append(failing, probeFor(peer, &up, &up))
		healthy = append(healthy, probeFor(peer, &up, &up))
	}

	clock := frozenNow
	evaluator := roster.NewEvaluator(testConfig(locations...), func() time.Time { return clock })
	state := roster.NewState()

	for i := 0; i < 4; i++ {
		state = evaluator.Evaluate(state, failing, true, false).State
		clock = clock.Add(30 * time.Second)
	}

	clock = clock.Add(20 * time.Minute)

	var duration time.Duration
	for i := 0; i < 6; i++ {
		result := evaluator.Evaluate(state, healthy, true, false)
		state = result.State
		clock = clock.Add(30 * time.Second)
		for _, transition := range result.Transitions {
			if transition.Kind == roster.KindNodeRecovered {
				duration = transition.Duration
			}
		}
	}

	assert.Greater(t, duration, 20*time.Minute, "the outage duration must be real, not zero")
}

func TestV6PreferredFallback_AdvertisesIPv6WhileBothAreHealthy(t *testing.T) {
	up := true
	location := config.Location{Name: "AMS", Policy: config.PolicyV6PreferredFallback}

	result := runCycles(t, testConfig(location), 1, []roster.LocationProbe{probeFor(location, &up, &up)})

	entry := entryFor(t, result, "AMS")
	require.NotNil(t, entry.NetType)
	assert.Equal(t, config.NetIPv6, *entry.NetType)
	assert.False(t, entry.Disabled)
	assert.Equal(t, string(config.PolicyV6PreferredFallback), entry.Diagnostics.Policy)
}

func TestV6PreferredFallback_FallsBackOnlyAfterHysteresis(t *testing.T) {
	up, down := true, false
	location := config.Location{Name: "AMS", Policy: config.PolicyV6PreferredFallback}
	cfg := testConfig(location)
	probes := []roster.LocationProbe{probeFor(location, &up, &down)}

	entry := entryFor(t, runCycles(t, cfg, 3, probes), "AMS")
	assert.Equal(t, config.NetIPv6, *entry.NetType, "three failures must not flap consumers")

	entry = entryFor(t, runCycles(t, cfg, 4, probes), "AMS")
	assert.Equal(t, config.NetIPv4, *entry.NetType)
}

func TestDiagnostics_CarryPerFamilyDetail(t *testing.T) {
	up, down := true, false
	location := config.Location{Name: "LIS"}

	result := runCycles(t, testConfig(location), 4, []roster.LocationProbe{probeFor(location, &up, &down)})

	diagnostics := entryFor(t, result, "LIS").Diagnostics
	require.NotNil(t, diagnostics)
	assert.Equal(t, string(config.PolicyAuto), diagnostics.Policy)
	assert.Nil(t, diagnostics.ConfiguredNetType)
	require.NotNil(t, diagnostics.SinceUtc)

	require.NotNil(t, diagnostics.IPv4)
	assert.True(t, diagnostics.IPv4.Up)
	assert.Equal(t, 0, diagnostics.IPv4.ConsecutiveFailures)
	require.NotNil(t, diagnostics.IPv4.WonBy)
	assert.Equal(t, "tyler", *diagnostics.IPv4.WonBy)

	require.NotNil(t, diagnostics.IPv6)
	assert.False(t, diagnostics.IPv6.Up)
	assert.Equal(t, 4, diagnostics.IPv6.ConsecutiveFailures)
	require.NotNil(t, diagnostics.IPv6.LastError)
	assert.Contains(t, *diagnostics.IPv6.LastError, "v6 boom")
}

func TestDiagnostics_UnprobedFamilyIsAbsent(t *testing.T) {
	up := true
	location := config.Location{Name: "HKG", NetType: netPtr(config.NetIPv4)}

	result := runCycles(t, testConfig(location), 1, []roster.LocationProbe{probeFor(location, &up, nil)})

	diagnostics := entryFor(t, result, "HKG").Diagnostics
	require.NotNil(t, diagnostics)
	assert.NotNil(t, diagnostics.IPv4)
	assert.Nil(t, diagnostics.IPv6, "IPv6 was never probed, so we report nothing about it")
	require.NotNil(t, diagnostics.ConfiguredNetType)
	assert.Equal(t, config.NetIPv4, *diagnostics.ConfiguredNetType)
}

func TestBreakOpenCleared_IsAnnouncedWhenTheRailLifts(t *testing.T) {
	up, down := true, false
	location := config.Location{Name: "LIS"}
	cfg := testConfig(location)
	evaluator := roster.NewEvaluator(cfg, func() time.Time { return frozenNow })

	// It takes FailuresToDisable cycles before the location would be disabled at all, and
	// only then does the rail see enough failures to trip.
	failing := []roster.LocationProbe{probeFor(location, &down, &down)}
	state := roster.NewState()
	for i := 0; i < 4; i++ {
		state = evaluator.Evaluate(state, failing, true, false).State
	}
	require.True(t, state.BreakOpenActive)

	result := evaluator.Evaluate(state, []roster.LocationProbe{probeFor(location, &up, &up)}, true, false)

	require.False(t, result.BreakOpen)
	assert.False(t, result.State.BreakOpenActive)
	require.Len(t, result.Transitions, 1)
	assert.Equal(t, roster.KindBreakOpenClear, result.Transitions[0].Kind)
	assert.Equal(t, "PDX", result.Transitions[0].Location)
}

// countKind is how many transitions of a kind a batch carries.
func countKind(transitions []roster.Transition, kind roster.Kind) int {
	n := 0
	for _, transition := range transitions {
		if transition.Kind == kind {
			n++
		}
	}
	return n
}

func TestRepeat_KeepsSayingItEveryIntervalUntilFixed(t *testing.T) {
	// One-shot was the bug: miss two messages and a dead location goes unmentioned forever.
	up, down := true, false
	location := config.Location{Name: "LIS"}
	cfg := testConfig(location)

	clock := frozenNow
	evaluator := roster.NewEvaluator(cfg, func() time.Time { return clock })
	probes := []roster.LocationProbe{probeFor(location, &up, &down)}

	// Settle into the degraded state; the change itself is announced once.
	state := roster.NewState()
	announced := 0
	for i := 0; i < 4; i++ {
		result := evaluator.Evaluate(state, probes, true, false)
		state = result.State
		announced += countKind(result.Transitions, roster.KindFamilyDown)
		clock = clock.Add(30 * time.Second)
	}
	require.Equal(t, 1, announced, "the state change is announced exactly once")

	// Five hours of no change should produce five repeats, one per hour.
	repeats := 0
	for hour := 0; hour < 5; hour++ {
		for tick := 0; tick < 120; tick++ { // 120 x 30s = one hour
			result := evaluator.Evaluate(state, probes, true, false)
			state = result.State
			clock = clock.Add(30 * time.Second)
			for _, transition := range result.Transitions {
				require.True(t, transition.Repeat, "an unchanged state can only produce repeats")
				repeats++
			}
		}
	}

	assert.Equal(t, 5, repeats, "one repeat per hour for five hours")
}

func TestRepeat_StopsOnRecoveryAndTheRecoveryIsAnnouncedOnce(t *testing.T) {
	up, down := true, false
	location := config.Location{Name: "LIS"}
	cfg := testConfig(location)

	clock := frozenNow
	evaluator := roster.NewEvaluator(cfg, func() time.Time { return clock })
	failing := []roster.LocationProbe{probeFor(location, &up, &down)}
	healthy := []roster.LocationProbe{probeFor(location, &up, &up)}

	state := roster.NewState()
	for i := 0; i < 4; i++ {
		state = evaluator.Evaluate(state, failing, true, false).State
		clock = clock.Add(30 * time.Second)
	}
	clock = clock.Add(90 * time.Minute) // at least one repeat is due
	state = evaluator.Evaluate(state, failing, true, false).State

	recoveries := 0
	for i := 0; i < 6; i++ {
		result := evaluator.Evaluate(state, healthy, true, false)
		state = result.State
		clock = clock.Add(30 * time.Second)
		recoveries += countKind(result.Transitions, roster.KindFamilyRecovered)
	}
	require.Equal(t, 1, recoveries)

	// Healthy again, so no amount of elapsed time produces anything further.
	clock = clock.Add(5 * time.Hour)
	assert.Empty(t, evaluator.Evaluate(state, healthy, true, false).Transitions)
}

func TestRepeat_ClockResetsWhenTheStateChanges(t *testing.T) {
	// Otherwise a location that has been broken for hours would emit a change announcement and
	// a repeat about the new state in the same breath.
	up, down := true, false
	target := config.Location{Name: "LIS"}

	// Peers, or the one location going down would trip the break-open rail instead.
	locations := []config.Location{target}
	for i := 0; i < 9; i++ {
		locations = append(locations, config.Location{Name: fmt.Sprintf("PEER%d", i)})
	}
	cfg := testConfig(locations...)

	withTarget := func(v4, v6 *bool) []roster.LocationProbe {
		probes := []roster.LocationProbe{probeFor(target, v4, v6)}
		for _, peer := range locations[1:] {
			probes = append(probes, probeFor(peer, &up, &up))
		}
		return probes
	}

	clock := frozenNow
	evaluator := roster.NewEvaluator(cfg, func() time.Time { return clock })

	// Narrow to IPv4, then leave it long enough that a repeat is overdue.
	state := roster.NewState()
	for i := 0; i < 4; i++ {
		state = evaluator.Evaluate(state, withTarget(&up, &down), true, false).State
		clock = clock.Add(30 * time.Second)
	}
	clock = clock.Add(3 * time.Hour)
	state = evaluator.Evaluate(state, withTarget(&up, &down), true, false).State

	// Now it goes fully down - a state change, announced.
	var sawChange bool
	for i := 0; i < 4; i++ {
		result := evaluator.Evaluate(state, withTarget(&down, &down), true, false)
		state = result.State
		clock = clock.Add(30 * time.Second)
		if countKind(result.Transitions, roster.KindNodeDown) > 0 {
			sawChange = true
		}
	}
	require.True(t, sawChange, "going fully down is a change, and must be announced")

	// A minute later nothing more is due, even though it has been broken for hours.
	clock = clock.Add(time.Minute)
	assert.Empty(t, evaluator.Evaluate(state, withTarget(&down, &down), true, false).Transitions,
		"the announcement reset the repeat clock")
}

func TestRepeat_ColdStartAlertsOnTheFirstCycleThatMaySpeak(t *testing.T) {
	// A location broken through the quiet window must not buy an hour of silence with an
	// announcement nobody received.
	up, down := true, false
	location := config.Location{Name: "LIS"}
	cfg := testConfig(location)

	clock := frozenNow
	evaluator := roster.NewEvaluator(cfg, func() time.Time { return clock })
	probes := []roster.LocationProbe{probeFor(location, &up, &down)}

	state := roster.NewState()
	for i := 0; i < 6; i++ {
		result := evaluator.Evaluate(state, probes, true, true) // suppressed
		state = result.State
		clock = clock.Add(30 * time.Second)
		require.Empty(t, result.Transitions)
	}

	result := evaluator.Evaluate(state, probes, true, false)
	require.Len(t, result.Transitions, 1, "the first cycle that may speak must say it")
	assert.Equal(t, roster.KindFamilyDown, result.Transitions[0].Kind)
	assert.True(t, result.Transitions[0].Repeat)
}

func TestRepeat_CoversNarrowedLocationsNotJustDownOnes(t *testing.T) {
	up, down := true, false
	target := config.Location{Name: "LIS"}

	// Peers keep the break-open rail out of it while one location is fully down.
	locations := []config.Location{target, {Name: "AMS"}}
	for i := 0; i < 8; i++ {
		locations = append(locations, config.Location{Name: fmt.Sprintf("PEER%d", i)})
	}
	cfg := testConfig(locations...)

	probes := []roster.LocationProbe{
		probeFor(target, &up, &down),         // narrowed to IPv4
		probeFor(locations[1], &down, &down), // fully down
	}
	for _, peer := range locations[2:] {
		probes = append(probes, probeFor(peer, &up, &up))
	}

	clock := frozenNow
	evaluator := roster.NewEvaluator(cfg, func() time.Time { return clock })

	state := roster.NewState()
	for i := 0; i < 4; i++ {
		state = evaluator.Evaluate(state, probes, true, false).State
		clock = clock.Add(30 * time.Second)
	}

	clock = clock.Add(61 * time.Minute)
	result := evaluator.Evaluate(state, probes, true, false)

	assert.Equal(t, 1, countKind(result.Transitions, roster.KindFamilyDown), "the narrowed one repeats")
	assert.Equal(t, 1, countKind(result.Transitions, roster.KindNodeDown), "so does the down one")
	for _, transition := range result.Transitions {
		assert.True(t, transition.Repeat)
	}
}

func TestConfigPinnedFleet_IsHealthyAndSilent(t *testing.T) {
	// The bug this whole review started from: a location pinned by config is running exactly
	// as intended, so it must not make the roster permanently Degraded, and must not produce
	// a recurring "still degraded" notice about a healthy fleet.
	up := true
	locations := []config.Location{
		{Name: "LIS"},
		{Name: "HKG", NetType: netPtr(config.NetIPv4)},
		{Name: "NRT", NetType: netPtr(config.NetIPv4)},
		{Name: "AMS", Policy: config.PolicyV6PreferredFallback},
	}
	cfg := testConfig(locations...)

	clock := frozenNow
	evaluator := roster.NewEvaluator(cfg, func() time.Time { return clock })

	probes := make([]roster.LocationProbe, 0, len(locations))
	for _, location := range locations {
		if location.NetType != nil {
			probes = append(probes, probeFor(location, &up, nil))
			continue
		}
		probes = append(probes, probeFor(location, &up, &up))
	}

	state := roster.NewState()
	for i := 0; i < 6; i++ {
		result := evaluator.Evaluate(state, probes, true, false)
		state = result.State
		clock = clock.Add(30 * time.Second)

		assert.Equal(t, roster.StatusHealthy, result.Response.Status)
		assert.Nil(t, result.Response.StatusReason)
		assert.Empty(t, result.Transitions)
	}

	// Well past the escalation window: still nothing to say.
	clock = clock.Add(3 * time.Hour)
	result := evaluator.Evaluate(state, probes, true, false)
	assert.Equal(t, roster.StatusHealthy, result.Response.Status)
	assert.Empty(t, result.Transitions, "a healthy fleet must never produce a periodic notice")

	// The advertised families are still correct - this is not achieved by dropping the pin.
	assert.Equal(t, config.NetIPv4, *entryFor(t, result, "HKG").NetType)
	assert.Equal(t, config.NetIPv6, *entryFor(t, result, "AMS").NetType)
	assert.Nil(t, entryFor(t, result, "LIS").NetType)
}

func TestPreferredPolicy_HealthyEmitsNothing(t *testing.T) {
	// V6PreferredFallback advertising IPv6 while both families are up is the configured
	// norm, not IPv4 having failed.
	up := true
	location := config.Location{Name: "AMS", Policy: config.PolicyV6PreferredFallback}
	evaluator := roster.NewEvaluator(testConfig(location), func() time.Time { return frozenNow })

	// restoredState semantics: alerts are live from cycle 1, and AMS has no persisted state.
	result := evaluator.Evaluate(roster.NewState(), []roster.LocationProbe{probeFor(location, &up, &up)}, true, false)

	assert.Empty(t, result.Transitions)
	assert.Equal(t, roster.StatusHealthy, result.Response.Status)
}

func TestPreferredPolicy_FallbackAndRecoveryAreAnnounced(t *testing.T) {
	up, down := true, false
	location := config.Location{Name: "AMS", Policy: config.PolicyV6PreferredFallback}
	cfg := testConfig(location)
	evaluator := roster.NewEvaluator(cfg, func() time.Time { return frozenNow })

	failing := []roster.LocationProbe{probeFor(location, &up, &down)}
	healthy := []roster.LocationProbe{probeFor(location, &up, &up)}

	state := roster.NewState()
	var fellBack *roster.Transition
	for i := 0; i < 4; i++ {
		result := evaluator.Evaluate(state, failing, true, false)
		state = result.State
		for j := range result.Transitions {
			if result.Transitions[j].Kind == roster.KindFamilyDown {
				fellBack = &result.Transitions[j]
			}
		}
	}
	require.NotNil(t, fellBack, "losing the preferred family must be announced")
	assert.Equal(t, config.NetIPv6, *fellBack.Family, "IPv6 is what failed")
	assert.Equal(t, config.NetIPv4, *fellBack.AdvertisedNetType)

	var recovered *roster.Transition
	for i := 0; i < 6; i++ {
		result := evaluator.Evaluate(state, healthy, true, false)
		state = result.State
		for j := range result.Transitions {
			if result.Transitions[j].Kind == roster.KindFamilyRecovered {
				recovered = &result.Transitions[j]
			}
		}
	}
	require.NotNil(t, recovered, "returning to the preferred family must be announced")
	assert.Equal(t, config.NetIPv6, *recovered.Family)
}

func TestBreakOpen_AnnouncesOnTheFirstUnsuppressedCycle(t *testing.T) {
	// A NATS outage present at boot happens inside the cold-start quiet window. Consuming the
	// notification there left the host silent for a full re-notify period.
	up := true
	location := config.Location{Name: "LIS"}
	cfg := testConfig(location)

	clock := frozenNow
	evaluator := roster.NewEvaluator(cfg, func() time.Time { return clock })
	probes := []roster.LocationProbe{probeFor(location, &up, &up)}

	state := roster.NewState()
	for i := 0; i < 2; i++ {
		result := evaluator.Evaluate(state, probes, false, true) // NATS down, alerts suppressed
		state = result.State
		clock = clock.Add(30 * time.Second)
		require.True(t, result.BreakOpen)
		assert.Empty(t, result.Transitions)
	}

	result := evaluator.Evaluate(state, probes, false, false)
	require.Len(t, result.Transitions, 1, "the first cycle that may alert must announce it")
	assert.Equal(t, roster.KindBreakOpen, result.Transitions[0].Kind)
	assert.False(t, result.Transitions[0].Repeat, "this is the initial announcement, not a repeat")
}

func TestBreakOpen_RepeatsEveryIntervalWhileOpen(t *testing.T) {
	up := true
	location := config.Location{Name: "LIS"}
	cfg := testConfig(location)

	clock := frozenNow
	evaluator := roster.NewEvaluator(cfg, func() time.Time { return clock })
	probes := []roster.LocationProbe{probeFor(location, &up, &up)}

	// Announced immediately, then quiet inside the interval.
	result := evaluator.Evaluate(roster.NewState(), probes, false, false)
	state := result.State
	require.Len(t, result.Transitions, 1)
	assert.False(t, result.Transitions[0].Repeat, "the first one is not a repeat")
	clock = clock.Add(30 * time.Second)

	for i := 0; i < 3; i++ {
		out := evaluator.Evaluate(state, probes, false, false)
		state = out.State
		clock = clock.Add(30 * time.Second)
		assert.Empty(t, out.Transitions, "no chatter inside the interval")
	}

	// Then once per interval, indefinitely.
	repeats := 0
	for hour := 0; hour < 3; hour++ {
		clock = clock.Add(61 * time.Minute)
		out := evaluator.Evaluate(state, probes, false, false)
		state = out.State
		for _, transition := range out.Transitions {
			assert.Equal(t, roster.KindBreakOpen, transition.Kind)
			assert.True(t, transition.Repeat)
			assert.Positive(t, transition.Duration)
			repeats++
		}
	}
	assert.Equal(t, 3, repeats)

	// Clearing stops it and is announced once.
	out := evaluator.Evaluate(state, probes, true, false)
	require.Len(t, out.Transitions, 1)
	assert.Equal(t, roster.KindBreakOpenClear, out.Transitions[0].Kind)
}

func TestState_PrunesLocationsRemovedFromConfig(t *testing.T) {
	up := true
	lis := config.Location{Name: "LIS"}
	ams := config.Location{Name: "AMS"}

	both := testConfig(lis, ams)
	evaluator := roster.NewEvaluator(both, func() time.Time { return frozenNow })
	state := evaluator.Evaluate(roster.NewState(), []roster.LocationProbe{
		probeFor(lis, &up, &up), probeFor(ams, &up, &up),
	}, true, false).State
	require.Len(t, state.Locations, 2)

	// AMS leaves the config; its state must not linger forever.
	onlyLis := roster.NewEvaluator(testConfig(lis), func() time.Time { return frozenNow })
	state = onlyLis.Evaluate(state, []roster.LocationProbe{probeFor(lis, &up, &up)}, true, false).State

	assert.Len(t, state.Locations, 1)
	_, ok := state.Get("AMS")
	assert.False(t, ok)
}

func TestHealth_DistinguishesConfigPinsFromRealDegradation(t *testing.T) {
	// The whole reason the verdict is computed here rather than by each consumer: a location
	// pinned to one family by config is running exactly as intended, while one narrowed to the
	// same family by health is not. They look identical from NetType alone.
	up, down := true, false
	pinned := config.Location{Name: "HKG", NetType: netPtr(config.NetIPv4)}
	narrowed := config.Location{Name: "LIS"}
	target := config.Location{Name: "LIM"}

	// Peers so taking one location out does not trip the break-open rail.
	locations := []config.Location{pinned, narrowed, target}
	probes := []roster.LocationProbe{
		probeFor(pinned, &up, nil),     // pinned family healthy
		probeFor(narrowed, &up, &down), // IPv6 died - real degradation
		probeFor(target, &down, &down), // gone entirely
	}
	for i := 0; i < 9; i++ {
		peer := config.Location{Name: fmt.Sprintf("PEER%d", i)}
		locations = append(locations, peer)
		probes = append(probes, probeFor(peer, &up, &up))
	}

	result := runCycles(t, testConfig(locations...), 4, probes)

	assert.Equal(t, roster.HealthOk, entryFor(t, result, "HKG").Diagnostics.Health,
		"advertising IPv4 because config said so is not degraded")
	assert.Equal(t, roster.HealthDegraded, entryFor(t, result, "LIS").Diagnostics.Health,
		"advertising IPv4 because IPv6 died is degraded")
	assert.Equal(t, roster.HealthDown, entryFor(t, result, "LIM").Diagnostics.Health)

	// Both pinned locations advertise the same NetType, which is why NetType alone cannot
	// tell a consumer them apart.
	assert.Equal(t, config.NetIPv4, *entryFor(t, result, "HKG").NetType)
	assert.Equal(t, config.NetIPv4, *entryFor(t, result, "LIS").NetType)

	for _, name := range []string{"PEER0", "PEER8"} {
		assert.Equal(t, roster.HealthOk, entryFor(t, result, name).Diagnostics.Health)
	}
}
