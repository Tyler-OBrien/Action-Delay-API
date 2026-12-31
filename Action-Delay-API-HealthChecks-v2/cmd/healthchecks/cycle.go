package main

import (
	"context"
	"log/slog"
	"time"

	"action-delay-api-healthchecks/v2/internal/config"
	"action-delay-api-healthchecks/v2/internal/edge"
	"action-delay-api-healthchecks/v2/internal/probe"
	"action-delay-api-healthchecks/v2/internal/roster"
)

// coldStartQuietCycles keeps a cold start from paging about a fleet it has only just started
// watching. A start that restored state from disk is not quiet: those verdicts are not new.
const coldStartQuietCycles = 2

// pendingMaxAge bounds how long an undelivered alert is worth retrying. A stale "LAX went
// down" is worse than silence, and dropping keeps the buffer from growing without limit.
const pendingMaxAge = 5 * time.Minute

// connectionChecker reports whether the local NATS connection is usable.
type connectionChecker interface{ IsConnected() bool }

// alertEmitter is the slice of the alerter the cycle needs. Depending on this rather than the
// concrete type keeps the retry bookkeeping testable without a Slack server.
type alertEmitter interface {
	Emit(ctx context.Context, transitions []roster.Transition) error
}

type cycler struct {
	cfg       *config.Config
	prober    *probe.Runner
	evaluator *roster.Evaluator
	store     *roster.Store
	stateFile *roster.StateFile
	alerter   alertEmitter
	nats      connectionChecker
	workers   chan edge.WorkerState // what workers say about themselves
	log       *slog.Logger

	state           *roster.State
	completedCycles int
	restoredState   bool

	// pending holds transitions Slack would not take, to prepend to the next cycle's post.
	pending   []roster.Transition
	pendingAt time.Time
}

// run drives the probe/evaluate/publish loop until ctx is cancelled.
func (c *cycler) run(ctx context.Context) {
	if restored := c.stateFile.Load(); restored != nil {
		c.state = restored
		c.restoredState = true
		// Stamped with when the snapshot was actually taken, not now: consumers key their
		// staleness checks off GeneratedAtUtc, and claiming this hour-old data is fresh
		// defeats exactly those checks on every restart.
		c.store.Publish(roster.BuildFromRestoredState(c.cfg, restored, restored.SavedAtUtc))
	}

	ticker := time.NewTicker(c.cfg.Roster.CheckInterval())
	defer ticker.Stop()

	// Run immediately, then on ticks. A cycle that overruns its interval simply causes the
	// ticker to drop ticks, which is the overlap suppression we want.
	c.once(ctx)
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			c.once(ctx)
		case message := <-c.workers:
			c.hear(message)
		}
	}
}

// hear acts on a worker's message at once, because it may be offline before the next cycle. Between
// cycles nothing else touches the state.
func (c *cycler) hear(message edge.WorkerState) {
	log := c.log.With("location", message.Location)
	switch message.State {
	case edge.WorkerLeaving:
		state, refused := c.evaluator.Announce(c.state, message.Location)
		if state == nil {
			log.Warn("a worker says it goes offline, but that doesn't count", "reason", refused)
			return
		}
		log.Info("a worker goes offline soon, off the roster until it is back", "atMost", roster.RestartWindow.String())
		c.state = state
		c.store.Publish(c.store.Current().WithRestarting(state, time.Now()))
	case edge.WorkerStarted:
		state := c.evaluator.Started(c.state, message.Location)
		if state == nil {
			return // not after an announcement
		}
		log.Info("a worker is back after its restart, on the roster again once its checks succeed")
		c.state = state
	}
	if !c.state.BreakOpenActive {
		if err := c.stateFile.Save(c.state); err != nil {
			c.log.Error("failed to persist roster state", "path", c.stateFile.Path(), "err", err)
		}
	}
}

func (c *cycler) once(ctx context.Context) {
	toProbe := make([]config.Location, 0, len(c.cfg.Locations))
	for _, location := range c.cfg.Locations {
		if !location.Disabled {
			toProbe = append(toProbe, location)
		}
	}
	if len(toProbe) == 0 {
		// Still publish, or the endpoint would serve the startup response forever.
		c.log.Warn("every configured location is disabled, nothing to probe")
		c.store.Publish(roster.BuildFromConfig(c.cfg, time.Now(), roster.StatusHealthy,
			"Every configured location is disabled; nothing is being probed."))
		return
	}

	probes := c.prober.All(ctx, toProbe)
	if ctx.Err() != nil {
		return
	}

	suppressAlerts := !c.restoredState && c.completedCycles < coldStartQuietCycles
	result := c.evaluator.Evaluate(c.state, probes, c.nats.IsConnected(), suppressAlerts)

	c.state = result.State
	c.store.Publish(result.Response)

	// State is never persisted while broken open: the counters are frozen, and writing them
	// would just re-freeze the same values on the next restart.
	if !result.BreakOpen {
		if err := c.stateFile.Save(c.state); err != nil {
			c.log.Error("failed to persist roster state", "path", c.stateFile.Path(), "err", err)
		}
	}

	c.deliver(ctx, result.Transitions)
	c.completedCycles++

	c.log.Info("roster cycle complete",
		"status", result.Response.Status,
		"enabled", result.Response.EnabledCount,
		"total", result.Response.TotalConfigured,
		"breakOpen", result.BreakOpen,
		"transitions", len(result.Transitions))
}

// deliver posts this cycle's transitions along with anything a previous cycle could not get
// out, and keeps them if Slack still will not take them.
func (c *cycler) deliver(ctx context.Context, transitions []roster.Transition) {
	if len(c.pending) > 0 && time.Since(c.pendingAt) > pendingMaxAge {
		c.log.Warn("dropping undelivered roster alerts, too old to be useful",
			"count", len(c.pending), "age", time.Since(c.pendingAt).Round(time.Second))
		c.pending = nil
	}

	batch := append(c.pending, transitions...)
	if len(batch) == 0 {
		return
	}

	if err := c.alerter.Emit(ctx, batch); err != nil {
		if len(c.pending) == 0 {
			c.pendingAt = time.Now()
		}
		c.pending = batch
		return
	}
	c.pending = nil
}
