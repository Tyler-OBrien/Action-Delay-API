package incidentmon

import (
	"context"
	"crypto/rand"
	"fmt"
	"log/slog"
	"strconv"
	"strings"
	"time"
)

// Incident is a row of Core's "Incident" table.
type Incident struct {
	ID             string
	RuleID         string
	InternalRuleID string
	Target         string
	TargetType     TargetType
	Type           string
	StartedAt      time.Time
	EndedAt        *time.Time
	CurrentValue   string
	ThresholdValue string
}

// Store is the Postgres side.
type Store interface {
	Jobs(ctx context.Context) ([]Job, error)
	// ActiveIncidents returns the active incidents by rule ID.
	ActiveIncidents(ctx context.Context) (map[string]*Incident, error)
	Create(ctx context.Context, incident *Incident) error
	// Update saves the current and threshold values of an incident that is still active.
	Update(ctx context.Context, incident *Incident) error
	// End saves the values and EndedAt, and marks the incident inactive.
	End(ctx context.Context, incident *Incident) error
}

// Metrics is the ClickHouse side.
type Metrics interface {
	ErrorCounts(ctx context.Context) (map[string]uint64, error)
	Baselines(ctx context.Context) (map[string]Baseline, error)
	RecentMedians(ctx context.Context) (map[string]float64, error)
	Latest(ctx context.Context, table string, sources []string) (map[string]time.Time, error)
}

// Poster sends a Slack message.
type Poster interface {
	Post(ctx context.Context, text string) error
}

// Engine runs the rounds.
type Engine struct {
	Logger  *slog.Logger
	Store   Store
	Metrics Metrics
	// Slack gets every message. BunnySlack, if set, gets the ones about Bunny jobs instead.
	// With neither set, incidents are only written to the table.
	Slack      Poster
	BunnySlack Poster
	// DryRun logs what would be written and posted, and does neither.
	DryRun   bool
	Interval time.Duration
	Now      func() time.Time
}

// Run does a round, waits Interval, and repeats until ctx ends.
func (e *Engine) Run(ctx context.Context) {
	for {
		e.RunOnce(ctx)
		select {
		case <-ctx.Done():
			return
		case <-time.After(e.Interval):
		}
	}
}

// RunOnce does one round and reports whether every part of it worked.
func (e *Engine) RunOnce(ctx context.Context) bool {
	ok := true
	failed := func(what string, err error) {
		if ctx.Err() == nil {
			e.Logger.Error("Could not read "+what+", its rules are skipped this round", "error", err.Error())
		}
		ok = false
	}
	in := Inputs{Now: e.Now()}
	var err error
	if in.Jobs, err = e.Store.Jobs(ctx); err != nil {
		failed("the jobs", err)
		return false // nothing can be decided without them
	}
	active, err := e.Store.ActiveIncidents(ctx)
	if err != nil {
		failed("the active incidents", err)
		return false
	}
	if in.ErrorCounts, err = e.Metrics.ErrorCounts(ctx); err != nil {
		failed("the API error counts", err)
		in.ErrorCounts = nil // whatever came back with the error is not to be trusted
	}
	if in.Baselines, err = e.Metrics.Baselines(ctx); err != nil {
		failed("the run length baselines", err)
		in.Baselines = nil // whatever came back with the error is not to be trusted
	}
	if in.RecentMedians, err = e.Metrics.RecentMedians(ctx); err != nil {
		failed("the recent run lengths", err)
		in.RecentMedians = nil // whatever came back with the error is not to be trusted
	}
	if in.CronLatest, err = e.Metrics.Latest(ctx, "cron", CronSources); err != nil {
		failed("the cron sources", err)
		in.CronLatest = nil // whatever came back with the error is not to be trusted
	}
	ciSources := make([]string, len(CISources))
	for i, source := range CISources {
		ciSources[i] = source.Name
	}
	if in.CILatest, err = e.Metrics.Latest(ctx, "yabs_results", ciSources); err != nil {
		failed("the CI sources", err)
		in.CILatest = nil // whatever came back with the error is not to be trusted
	}
	if ctx.Err() != nil {
		return false
	}

	results := Evaluate(in)
	var order []string
	groups := map[string][]Result{}
	for _, result := range results {
		if _, seen := groups[result.RuleID]; !seen {
			order = append(order, result.RuleID)
		}
		groups[result.RuleID] = append(groups[result.RuleID], result)
	}
	violated, opened, closed := 0, 0, 0
	for _, ruleID := range order {
		didOpen, didClose, isViolated, err := e.apply(ctx, groups[ruleID], active[ruleID])
		if err != nil {
			e.Logger.Error("Could not save the incident", "rule", ruleID, "error", err.Error())
			ok = false
		}
		if isViolated {
			violated++
		}
		if didOpen {
			opened++
		}
		if didClose {
			closed++
		}
	}
	e.Logger.Info("Round over", "rules", len(results), "violated", violated,
		"opened", opened, "closed", closed, "active_before", len(active))
	return ok
}

// apply brings one rule ID's incident in line with its rules' verdicts: open one if any rule is
// violated and none is active, close the active one if none is violated, refresh its values if
// it goes on.
func (e *Engine) apply(ctx context.Context, group []Result, existing *Incident) (opened, closed, violated bool, err error) {
	var first *Result
	for i := range group {
		if group[i].Violated {
			first = &group[i]
			break
		}
	}
	now := e.Now().UTC()
	switch {
	case first != nil && existing == nil:
		incident := &Incident{
			ID: newUUID(), RuleID: first.RuleID, InternalRuleID: first.InternalID,
			Target: first.Target, TargetType: first.TargetType, Type: first.Type,
			StartedAt: now, CurrentValue: first.Current, ThresholdValue: first.Threshold,
		}
		e.Logger.Info("Incident opened", "rule", incident.InternalRuleID, "target", incident.Target,
			"value", incident.CurrentValue, "threshold", incident.ThresholdValue, "id", incident.ID)
		if e.DryRun {
			return true, false, true, nil
		}
		if err := e.Store.Create(ctx, incident); err != nil {
			return false, false, true, err
		}
		e.post(ctx, incident, DetectedMessage(incident))
		return true, false, true, nil

	case first == nil && existing != nil:
		// Close with the last reading of the rule that opened it, if it gave one.
		for _, result := range group {
			if result.InternalID == existing.InternalRuleID && result.Current != "" {
				existing.CurrentValue, existing.ThresholdValue = result.Current, result.Threshold
			}
		}
		existing.EndedAt = &now
		e.Logger.Info("Incident closed", "rule", existing.InternalRuleID, "target", existing.Target,
			"value", existing.CurrentValue, "lasted", now.Sub(existing.StartedAt).Round(time.Second).String(), "id", existing.ID)
		if e.DryRun {
			return false, true, false, nil
		}
		if err := e.Store.End(ctx, existing); err != nil {
			return false, false, false, err
		}
		e.post(ctx, existing, ResolvedMessage(existing))
		return false, true, false, nil

	case first != nil && existing != nil:
		existing.CurrentValue, existing.ThresholdValue = first.Current, first.Threshold
		if e.DryRun {
			return false, false, true, nil
		}
		return false, false, true, e.Store.Update(ctx, existing)
	}
	return false, false, false, nil
}

func (e *Engine) post(ctx context.Context, incident *Incident, text string) {
	poster := e.Slack
	target := strings.ToLower(incident.Target)
	if e.BunnySlack != nil && (strings.Contains(target, "bunny") || strings.Contains(target, "bny")) {
		poster = e.BunnySlack
	}
	if poster == nil {
		return
	}
	if err := poster.Post(ctx, text); err != nil {
		e.Logger.Warn("Could not post the incident to Slack, it is in the table", "id", incident.ID, "error", err.Error())
	}
}

// DetectedMessage is the Slack text for a new incident.
func DetectedMessage(incident *Incident) string {
	return ":rotating_light: *INCIDENT DETECTED* :rotating_light:\n" + messageBody(incident) + "\n"
}

// ResolvedMessage is the Slack text for a closed incident.
func ResolvedMessage(incident *Incident) string {
	return ":white_check_mark: *INCIDENT RESOLVED* :white_check_mark:\n" + messageBody(incident)
}

func messageBody(incident *Incident) string {
	return fmt.Sprintf("*Job Name:* %s\n*Job Type:* %s\n*Type:* %s\n*Detected At:* %s UTC\n*Value:* %s\n*Threshold:* %s\n*Id:* %s\n",
		incident.Target, incident.TargetType, incident.RuleID, incident.StartedAt.UTC().Format("2006-01-02 15:04:05"),
		FormatMilliseconds(incident.CurrentValue), FormatMilliseconds(incident.ThresholdValue), incident.ID)
}

// FormatMilliseconds prints a whole number of milliseconds as 850ms, 12.3s, 4.5m, 2.5h or 1.2d.
// Anything else (a date, a count with text) is returned as it is.
func FormatMilliseconds(value string) string {
	ms, err := strconv.ParseInt(strings.TrimSpace(value), 10, 64)
	if err != nil {
		return value
	}
	switch {
	case ms < 1000:
		return fmt.Sprintf("%dms", ms)
	case ms < 60_000:
		return fmt.Sprintf("%.1fs", float64(ms)/1000)
	case ms < 3_600_000:
		return fmt.Sprintf("%.1fm", float64(ms)/60_000)
	case ms < 86_400_000:
		return fmt.Sprintf("%.1fh", float64(ms)/3_600_000)
	}
	return fmt.Sprintf("%.1fd", float64(ms)/86_400_000)
}

func newUUID() string {
	var b [16]byte
	_, _ = rand.Read(b[:])
	b[6] = b[6]&0x0f | 0x40
	b[8] = b[8]&0x3f | 0x80
	return fmt.Sprintf("%x-%x-%x-%x-%x", b[0:4], b[4:6], b[6:8], b[8:10], b[10:16])
}
