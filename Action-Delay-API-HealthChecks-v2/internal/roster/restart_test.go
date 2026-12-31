package roster_test

import (
	"fmt"
	"io"
	"log/slog"
	"path/filepath"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"action-delay-api-healthchecks/v2/internal/config"
	"action-delay-api-healthchecks/v2/internal/roster"
)

// fleet runs cycles a minute apart. All locations are up unless a test says otherwise.
type fleet struct {
	t           *testing.T
	cfg         *config.Config
	evaluator   *roster.Evaluator
	now         time.Time
	state       *roster.State
	v4Down      map[string]bool
	v6Down      map[string]bool
	transitions []roster.Transition
}

func newFleet(t *testing.T, size int) *fleet {
	var locations []config.Location
	for i := range size {
		locations = append(locations, config.Location{Name: fmt.Sprintf("L%02d", i)})
	}
	f := &fleet{t: t, cfg: testConfig(locations...), now: frozenNow, state: roster.NewState(), v4Down: map[string]bool{}, v6Down: map[string]bool{}}
	f.evaluator = roster.NewEvaluator(f.cfg, func() time.Time { return f.now })
	f.minutes(1)
	return f
}

func (f *fleet) set(name string, up bool) { f.v4Down[name], f.v6Down[name] = !up, !up }

// minutes runs that many cycles and returns the last one. The alerts of all are kept.
func (f *fleet) minutes(n int) roster.Result {
	f.t.Helper()
	var result roster.Result
	for range n {
		f.now = f.now.Add(time.Minute)
		var probes []roster.LocationProbe
		for _, location := range f.cfg.Locations {
			v4, v6 := !f.v4Down[location.Name], !f.v6Down[location.Name]
			probes = append(probes, probeFor(location, &v4, &v6))
		}
		result = f.evaluator.Evaluate(f.state, probes, true, false)
		f.state = result.State
		f.transitions = append(f.transitions, result.Transitions...)
	}
	return result
}

func (f *fleet) announce(name string) string {
	state, refused := f.evaluator.Announce(f.state, name)
	if state != nil {
		f.state = state
	}
	return refused
}

func (f *fleet) health(result roster.Result, name string) string {
	entry := entryFor(f.t, result, name)
	assert.Equal(f.t, entry.Diagnostics.Health == roster.HealthDown || entry.Diagnostics.Health == roster.HealthRestarting, entry.Disabled)
	return entry.Diagnostics.Health
}

func TestRestart_IsOffTheRosterAtOnceAndBackWithTheFirstGoodCheck(t *testing.T) {
	f := newFleet(t, 20)
	before := f.minutes(1)
	require.Empty(t, f.announce("L03"))

	// Core sees it before the next cycle, and the roster doesn't claim to be newer than it is.
	served := before.Response.WithRestarting(f.state, f.now)
	assert.True(t, served.Locations[3].Disabled)
	assert.Equal(t, roster.HealthRestarting, served.Locations[3].Diagnostics.Health)
	assert.Equal(t, 19, served.EnabledCount)
	assert.Equal(t, before.Response.GeneratedAtUtc, served.GeneratedAtUtc)
	assert.False(t, before.Response.Locations[3].Disabled, "the served roster is a copy")

	// It still answers until the machine goes down. That must not count as being back.
	assert.Equal(t, roster.HealthRestarting, f.health(f.minutes(2), "L03"))
	f.set("L03", false)
	result := f.minutes(6) // longer than it takes to be called down
	assert.Equal(t, roster.HealthRestarting, f.health(result, "L03"))
	assert.Contains(t, *result.Response.StatusReason, "1 restarting")

	f.set("L03", true)
	assert.Equal(t, roster.HealthOk, f.health(f.minutes(1), "L03"))
	assert.Empty(t, f.transitions, "nobody has to be told about a planned restart")

	// After that it is a location like any other.
	f.set("L03", false)
	assert.Equal(t, roster.HealthDown, f.health(f.minutes(4), "L03"))
	require.Len(t, f.transitions, 1)
	assert.Equal(t, roster.KindNodeDown, f.transitions[0].Kind)
}

func TestRestart_ShorterThanACycleEndsWithTheWorkersOwnMessage(t *testing.T) {
	f := newFleet(t, 20)
	assert.Nil(t, f.evaluator.Started(f.state, "L03"), "a normal start changes nothing")
	require.Empty(t, f.announce("L03"))
	assert.Equal(t, roster.HealthRestarting, f.health(f.minutes(1), "L03"))

	f.state = f.evaluator.Started(f.state, "L03")
	require.NotNil(t, f.state)
	assert.Equal(t, roster.HealthOk, f.health(f.minutes(1), "L03"))
	assert.Empty(t, f.transitions)
}

func TestRestart_ThatNeverHappensEndsAfter15Minutes(t *testing.T) {
	f := newFleet(t, 20)
	require.Empty(t, f.announce("L03"))
	for minute := 1; minute < 15; minute++ {
		// Saying it again doesn't make it longer.
		assert.Equal(t, "already announced", f.announce("L03"))
		require.Equal(t, roster.HealthRestarting, f.health(f.minutes(1), "L03"), "minute %d", minute)
	}
	assert.Equal(t, "already announced", f.announce("L03"))
	assert.Equal(t, roster.HealthOk, f.health(f.minutes(1), "L03"), "back at once, without 6 good checks in a row")

	// A worker that announces in a loop stays on the roster for the rest of the hour.
	for range 44 {
		assert.Equal(t, "announced less than an hour ago", f.announce("L03"))
		require.Equal(t, roster.HealthOk, f.health(f.minutes(1), "L03"))
	}
	f.minutes(1)
	assert.Empty(t, f.announce("L03"))
	assert.Empty(t, f.transitions)
}

func TestRestart_NotBackInTimeIsDownAtOnceWithTheUsualAlert(t *testing.T) {
	f := newFleet(t, 20)
	require.Empty(t, f.announce("L03"))
	f.set("L03", false)
	f.minutes(14)
	require.Empty(t, f.transitions)

	assert.Equal(t, roster.HealthDown, f.health(f.minutes(1), "L03"))
	require.Len(t, f.transitions, 1)
	assert.Equal(t, roster.KindNodeDown, f.transitions[0].Kind)
	assert.Equal(t, 15*time.Minute, f.transitions[0].Duration)

	f.set("L03", true)
	assert.Equal(t, roster.HealthDown, f.health(f.minutes(5), "L03"))
	assert.Equal(t, roster.HealthOk, f.health(f.minutes(1), "L03"), "from here the usual 6 good checks")
}

func TestRestart_IsOnlyOverWhenBothFamiliesThatWorkedAreBack(t *testing.T) {
	f := newFleet(t, 20)
	require.Empty(t, f.announce("L03"))
	f.set("L03", false)
	f.minutes(2)
	f.v4Down["L03"] = false
	assert.Equal(t, roster.HealthRestarting, f.health(f.minutes(5), "L03"))
	assert.Equal(t, roster.HealthDegraded, f.health(f.minutes(8), "L03"), "after 15 minutes with the one that works")
	require.Len(t, f.transitions, 1)
	assert.Equal(t, roster.KindFamilyDown, f.transitions[0].Kind)

	// One that was already down before doesn't have to come back.
	f = newFleet(t, 20)
	f.v6Down["L03"] = true
	f.minutes(4)
	require.Empty(t, f.announce("L03"))
	f.set("L03", false)
	f.minutes(2)
	f.v4Down["L03"] = false
	assert.Equal(t, roster.HealthDegraded, f.health(f.minutes(1), "L03"))
}

func TestRestart_SurvivesARestartOfTheHealthChecks(t *testing.T) {
	f := newFleet(t, 20)
	require.Empty(t, f.announce("L03"))
	f.minutes(9)

	file := roster.NewStateFile(filepath.Join(t.TempDir(), "state.json"), 60*365*24*time.Hour, slog.New(slog.NewTextHandler(io.Discard, nil)))
	reload := func() {
		require.NoError(t, file.Save(f.state))
		f.state = file.Load()
		require.NotNil(t, f.state)
	}
	reload()
	assert.True(t, roster.BuildFromRestoredState(f.cfg, f.state, f.now).Locations[3].Disabled)
	assert.Equal(t, roster.HealthRestarting, f.health(f.minutes(5), "L03"), "not forgotten")
	reload()
	assert.Equal(t, roster.HealthOk, f.health(f.minutes(1), "L03"), "and not longer than 15 minutes")

	// Without a usable time the announcement doesn't count.
	for _, broken := range []*roster.Restart{nil, {}, {AnnouncedUtc: f.now.Add(24 * time.Hour)}} {
		location, _ := f.state.Get("L03")
		location.Restart, location.Disabled = broken, true
		reload()
		assert.Equal(t, roster.HealthOk, f.health(f.minutes(1), "L03"))
	}
}

func TestRestart_WhichAnnouncementsCount(t *testing.T) {
	f := newFleet(t, 30)
	f.cfg.Locations[1].Disabled = true
	name := "berlin"
	f.cfg.Locations[2].NATSName = &name
	f.set("L04", false)
	f.minutes(4)

	assert.Equal(t, "no such location", f.announce("LXX"))
	assert.Equal(t, "no such location", f.announce("L01"), "off in the settings")
	assert.Equal(t, "no such location", f.announce("L02"), "goes by another name in NATS")
	assert.Equal(t, "already down", f.announce("L04"))
	assert.Empty(t, f.announce("berlin"))
	assert.Empty(t, f.announce("L05"))
	assert.Equal(t, "too many locations are restarting", f.announce("L06"), "a tenth of 29 at most")
	f.minutes(15)
	assert.Empty(t, f.announce("L06"))

	small := newFleet(t, 3)
	assert.Empty(t, small.announce("L00"), "always at least one")
	assert.Equal(t, "too many locations are restarting", small.announce("L01"))
}

func TestRestart_DoesNotCountTowardsAFaultOfOurOwn(t *testing.T) {
	f := newFleet(t, 20)
	f.cfg.Roster.BreakOpenFraction = 0.10
	for _, name := range []string{"L00", "L01"} {
		require.Empty(t, f.announce(name))
	}
	for _, name := range []string{"L00", "L01", "L02"} {
		f.set(name, false)
	}
	assert.False(t, f.minutes(5).BreakOpen, "one down and two restarting")
	assert.True(t, f.minutes(10).BreakOpen, "three down once the two should be back")
}
