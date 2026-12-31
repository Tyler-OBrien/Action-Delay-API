package roster

import (
	"time"
)

// RestartWindow is how long a location may be off the roster because its worker said it would go
// offline. After that the announcement no longer counts, whatever became of the restart: only the
// health checks decide again.
const RestartWindow = 15 * time.Minute

// restartPause is how long after an announcement the next one from the same location counts. Without
// it a worker that announces in a loop would stay off the roster for good.
const restartPause = time.Hour

// maxRestarting is the share of the locations that may be off the roster this way at once. Until
// every worker has a NATS login of its own, any of them could announce for all.
const maxRestarting = 0.10

// Restart is one announcement. Both times are by our clock.
type Restart struct {
	AnnouncedUtc time.Time `json:"AnnouncedUtc"`
	// Gone means the worker was away since: every probe failed once, or it said that it started.
	Gone bool `json:"Gone"`
	// Over means it was back before the window ended.
	Over bool `json:"Over"`
}

// restarting says whether the announcement still counts. A time in the future can only come from a
// clock that was changed or a damaged file, so it doesn't.
func (l *LocationState) restarting(now time.Time) bool {
	r := l.Restart
	return r != nil && !r.Over && !now.Before(r.AnnouncedUtc) && now.Sub(r.AnnouncedUtc) < RestartWindow
}

// Announce takes a location off the roster because its worker is about to go offline. It returns the
// new state, or nil and the reason when the announcement doesn't count.
func (e *Evaluator) Announce(previous *State, subject string) (*State, string) {
	now := e.now().UTC()
	name, enabled := "", 0
	for _, location := range e.cfg.Locations {
		if location.Disabled {
			continue
		}
		enabled++
		if location.SubjectName() == subject {
			name = location.Name
		}
	}
	if name == "" {
		return nil, "no such location"
	}

	restarting := 0
	for _, state := range previous.Locations {
		if state.restarting(now) {
			restarting++
		}
	}
	candidate := previous.Clone()
	state := candidate.getOrAdd(name)
	last := state.Restart
	switch {
	case state.restarting(now):
		return nil, "already announced"
	case last != nil && !now.Before(last.AnnouncedUtc) && now.Sub(last.AnnouncedUtc) < restartPause:
		return nil, "announced less than an hour ago"
	case state.Disabled:
		return nil, "already down"
	case restarting+1 > max(1, int(float64(enabled)*maxRestarting)):
		return nil, "too many locations are restarting"
	}
	state.Restart = &Restart{AnnouncedUtc: now}
	state.Disabled = true
	state.SinceUtc = &now
	return candidate, ""
}

// Started notes that a location's worker has just started. It only matters after an announcement:
// a restart can be shorter than the time between two checks.
func (e *Evaluator) Started(previous *State, subject string) *State {
	now := e.now().UTC()
	for _, location := range e.cfg.Locations {
		if location.SubjectName() != subject {
			continue
		}
		if state, ok := previous.Get(location.Name); ok && state.restarting(now) {
			candidate := previous.Clone()
			candidate.getOrAdd(location.Name).Restart.Gone = true
			return candidate
		}
	}
	return nil
}

// noteProbe follows a restart by the checks: first everything fails, then everything that worked
// before the announcement works again.
func (l *LocationState) noteProbe(probe LocationProbe, now time.Time) {
	if !l.restarting(now) {
		return
	}
	any, back := false, true
	for _, family := range []struct {
		probe *FamilyProbe
		state FamilyState
	}{{probe.IPv4, l.IPv4}, {probe.IPv6, l.IPv6}} {
		if family.probe == nil {
			continue
		}
		any = any || family.probe.Up
		back = back && (family.probe.Up || !family.state.Up)
	}
	if !any {
		l.Restart.Gone = true
	} else if back && l.Restart.Gone {
		l.Restart.Over = true
	}
}

// WithRestarting is this roster without a location that has just announced its restart. Everything
// else in it stays as measured, including its age.
func (r *Response) WithRestarting(state *State, now time.Time) *Response {
	out := *r
	out.Locations = append([]LocationEntry(nil), r.Locations...)
	out.EnabledCount = 0
	for i := range out.Locations {
		entry := &out.Locations[i]
		if s, ok := state.Get(entry.Name); ok && s.restarting(now) {
			entry.Disabled = true
			if entry.Diagnostics != nil {
				diagnostics := *entry.Diagnostics
				diagnostics.Health, diagnostics.SinceUtc = HealthRestarting, s.SinceUtc
				entry.Diagnostics = &diagnostics
			}
		}
		if !entry.Disabled {
			out.EnabledCount++
		}
	}
	return &out
}
