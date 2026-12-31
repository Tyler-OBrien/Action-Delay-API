package main

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"path/filepath"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"action-delay-api-healthchecks/v2/internal/config"
	"action-delay-api-healthchecks/v2/internal/edge"
	"action-delay-api-healthchecks/v2/internal/roster"
)

type fakeEmitter struct {
	err   error
	posts [][]roster.Transition
}

func (f *fakeEmitter) Emit(_ context.Context, transitions []roster.Transition) error {
	f.posts = append(f.posts, append([]roster.Transition(nil), transitions...))
	return f.err
}

func newCycler(emitter alertEmitter) *cycler {
	return &cycler{alerter: emitter, log: slog.New(slog.NewTextHandler(io.Discard, nil))}
}

func down(name string) roster.Transition {
	return roster.Transition{Kind: roster.KindNodeDown, Location: name}
}

func TestDeliver_HoldsUndeliveredAlertsForTheNextCycle(t *testing.T) {
	// AlertedState is advanced and persisted before delivery is attempted, so a dropped post
	// would never be retried by the evaluator - the alert would be lost outright.
	emitter := &fakeEmitter{err: errors.New("slack is down")}
	c := newCycler(emitter)

	c.deliver(context.Background(), []roster.Transition{down("LAX")})
	require.Len(t, c.pending, 1)

	c.deliver(context.Background(), []roster.Transition{down("CDG")})
	require.Len(t, c.pending, 2, "the second cycle's transitions join the held batch")

	emitter.err = nil
	c.deliver(context.Background(), []roster.Transition{down("LIM")})

	require.Len(t, emitter.posts, 3)
	assert.Len(t, emitter.posts[2], 3, "everything held goes out together once Slack recovers")
	assert.Empty(t, c.pending, "a successful post clears the backlog")
}

func TestDeliver_DropsAlertsTooOldToBeUseful(t *testing.T) {
	// A stale "LAX went down" is worse than silence, and an unbounded buffer is worse still.
	emitter := &fakeEmitter{err: errors.New("slack is down")}
	c := newCycler(emitter)

	c.deliver(context.Background(), []roster.Transition{down("LAX")})
	require.Len(t, c.pending, 1)

	c.pendingAt = time.Now().Add(-pendingMaxAge - time.Minute)
	emitter.err = nil
	c.deliver(context.Background(), []roster.Transition{down("CDG")})

	require.Len(t, emitter.posts, 2)
	assert.Len(t, emitter.posts[1], 1, "only the fresh transition survives")
	assert.Equal(t, "CDG", emitter.posts[1][0].Location)
}

func TestDeliver_NothingToSayPostsNothing(t *testing.T) {
	emitter := &fakeEmitter{}
	c := newCycler(emitter)

	c.deliver(context.Background(), nil)

	assert.Empty(t, emitter.posts)
}

func TestDeliver_PendingAgeIsMeasuredFromTheFirstFailure(t *testing.T) {
	// Not from the most recent one, or a long outage would keep resetting the clock and the
	// buffer would never expire.
	emitter := &fakeEmitter{err: errors.New("slack is down")}
	c := newCycler(emitter)

	c.deliver(context.Background(), []roster.Transition{down("LAX")})
	first := c.pendingAt

	c.deliver(context.Background(), []roster.Transition{down("CDG")})

	assert.Equal(t, first, c.pendingAt)
}

func TestHear_TakesALocationOffTheRosterBeforeTheNextCycle(t *testing.T) {
	cfg := &config.Config{LocationName: "PDX", Locations: []config.Location{{Name: "LAX"}, {Name: "CDG"}}}
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	c := newCycler(&fakeEmitter{})
	c.evaluator, c.state = roster.NewEvaluator(cfg, nil), roster.NewState()
	c.state.SavedAtUtc = time.Now() // as after a cycle
	c.store = roster.NewStore(roster.BuildFromConfig(cfg, time.Now(), roster.StatusHealthy, ""))
	c.stateFile = roster.NewStateFile(filepath.Join(t.TempDir(), "state.json"), time.Hour, log)

	c.hear(edge.WorkerState{Location: "nobody", State: edge.WorkerLeaving})
	c.hear(edge.WorkerState{Location: "LAX", State: edge.WorkerStarted})
	assert.Equal(t, 2, c.store.Current().EnabledCount)
	assert.Nil(t, c.stateFile.Load(), "nothing to keep")

	c.hear(edge.WorkerState{Location: "LAX", State: edge.WorkerLeaving})
	assert.True(t, c.store.Lean(false).Locations[0].Disabled)
	assert.False(t, c.store.Lean(false).Locations[1].Disabled)

	saved, ok := c.stateFile.Load().Get("LAX")
	require.True(t, ok)
	require.NotNil(t, saved.Restart, "a restart of this service in between doesn't forget it")
	assert.False(t, saved.Restart.Gone)

	c.hear(edge.WorkerState{Location: "LAX", State: edge.WorkerStarted})
	saved, _ = c.stateFile.Load().Get("LAX")
	assert.True(t, saved.Restart.Gone)
}
