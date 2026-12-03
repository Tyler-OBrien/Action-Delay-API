package main

import (
	"context"
	"errors"
	"io"
	"log/slog"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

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
