// Package alert turns roster transitions into Slack messages.
package alert

import (
	"context"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"action-delay-api-healthchecks/v2/internal/config"
	"action-delay-api-healthchecks/v2/internal/roster"
)

// emitBudget bounds how long a cycle will spend trying to deliver. Probing is blocked for the
// duration, so a Slack outage must not stall the thing the alert is about.
const emitBudget = 20 * time.Second

// Alerter renders transitions and posts them.
type Alerter struct {
	slack    *Slack
	webhook  string
	username string
	log      *slog.Logger
}

// New builds an alerter. A blank webhook URL leaves alerting log-only.
func New(slack *Slack, cfg *config.Config, log *slog.Logger) *Alerter {
	username := cfg.LocationName
	if username == "" {
		username = "roster"
	}
	return &Alerter{slack: slack, webhook: cfg.Slack.WebhookURL, username: username, log: log}
}

// Emit posts one cycle's transitions as a single message, and returns an error if it did not
// land so the caller can hold them for the next cycle.
//
// The log gets the full per-transition detail; Slack gets the summary. Debugging wants every
// probe target's error, an alert wants to fit on a phone screen.
func (a *Alerter) Emit(ctx context.Context, transitions []roster.Transition) error {
	if len(transitions) == 0 {
		return nil
	}

	detail := make([]string, 0, len(transitions))
	for _, transition := range transitions {
		detail = append(detail, Render(transition))
	}
	a.log.Warn("roster transitions", "count", len(transitions), "detail", strings.Join(detail, "\n"))

	if strings.TrimSpace(a.webhook) == "" {
		return nil
	}

	ctx, cancel := context.WithTimeout(ctx, emitBudget)
	defer cancel()

	if err := a.slack.Post(ctx, a.webhook, Summarize(a.username, transitions), a.username); err != nil {
		a.log.Error("failed to post roster alert to Slack", "err", err)
		return err
	}
	return nil
}

// Summarize folds a cycle's transitions into one compact message.
//
// Per-location failure text is deliberately left out: it is on /internal/locations and in the
// journal, and a wall of it is what makes an alert get ignored. Names stay, because knowing
// which locations moved is the whole point.
func Summarize(producer string, transitions []roster.Transition) string {
	var (
		fleet []string // break-open and other host-level lines, rendered in full
		lines []string
	)

	groups := []struct {
		kind   roster.Kind
		prefix string
	}{
		{roster.KindNodeDown, "🔴 down"},
		{roster.KindFamilyDown, "🟠 single-family"},
		{roster.KindFamilyRecovered, "🟢 recovered"},
		{roster.KindNodeRecovered, "🟢 back"},
	}

	byKind := make(map[roster.Kind][]roster.Transition, len(groups))
	for _, transition := range transitions {
		switch transition.Kind {
		case roster.KindBreakOpen, roster.KindBreakOpenClear:
			fleet = append(fleet, Render(transition))
		default:
			byKind[transition.Kind] = append(byKind[transition.Kind], transition)
		}
	}

	for _, group := range groups {
		found := byKind[group.kind]
		if len(found) == 0 {
			continue
		}
		names := make([]string, 0, len(found))
		for _, transition := range found {
			names = append(names, transition.Location)
		}
		line := fmt.Sprintf("%s (%d): %s", group.prefix, len(names), strings.Join(names, ", "))
		// One shared age is worth keeping - it is the difference between "just now" and
		// "this has been broken all afternoon".
		if age := sharedAge(found); age != "" {
			line += " —" + age
		}
		lines = append(lines, line)
	}

	out := append(fleet, lines...)
	if len(out) == 0 {
		return ""
	}
	return fmt.Sprintf("*%s*\n%s", producer, strings.Join(out, "\n"))
}

// sharedAge returns the age suffix when every transition in the group reports one and they
// agree to the minute, which is the common case for a batch that moved together.
func sharedAge(transitions []roster.Transition) string {
	first := age(transitions[0].Duration)
	if first == "" {
		return ""
	}
	for _, transition := range transitions[1:] {
		if age(transition.Duration) != first {
			return ""
		}
	}
	return first
}

// Render is the verbose single-transition form, used for the log line.
func Render(t roster.Transition) string {
	switch t.Kind {
	case roster.KindNodeDown:
		return renderNodeDown(t)

	case roster.KindNodeRecovered:
		return fmt.Sprintf("🟢 *%s* has RECOVERED — back in the roster%s.", t.Location, age(t.Duration))

	case roster.KindFamilyDown:
		return renderFamilyDown(t)

	case roster.KindFamilyRecovered:
		return fmt.Sprintf("🟢 *%s* %s recovered — back to its configured norm%s.",
			t.Location, family(t.Family), age(t.Duration))

	case roster.KindBreakOpen:
		still := ""
		if t.Repeat {
			still = fmt.Sprintf(" STILL%s", age(t.Duration))
		}
		return fmt.Sprintf("🚨 *%s* BROKEN OPEN%s — %s. Serving the configured roster, state frozen. "+
			"Investigate this host, not the edge.", t.Location, still, t.Detail)

	case roster.KindBreakOpenClear:
		return fmt.Sprintf("✅ *%s* recovered — %d/%d reachable, resuming normal roster evaluation.",
			t.Location, t.Affected, t.Total)

	default:
		return fmt.Sprintf("*%s*: %s", t.Location, t.Kind)
	}
}

func renderNodeDown(t roster.Transition) string {
	if t.Repeat {
		return fmt.Sprintf("🔴 *%s* is STILL DOWN%s — no change since it was first reported.",
			t.Location, age(t.Duration))
	}

	var b strings.Builder
	fmt.Fprintf(&b, "🔴 *%s* is DOWN — ", t.Location)
	if t.ConfigPinned {
		b.WriteString("pinned to a single family by config and that family failed. Not falling back (config override). ")
	} else {
		b.WriteString("every probed family failed. ")
	}
	if strings.TrimSpace(t.Detail) != "" {
		b.WriteString(t.Detail)
		b.WriteString(". ")
	}
	b.WriteString("Removed from the roster.")
	return b.String()
}

func renderFamilyDown(t roster.Transition) string {
	down := family(t.Family)
	advertised := family(t.AdvertisedNetType)

	if t.Repeat {
		return fmt.Sprintf("🟠 *%s* is STILL %s-only%s — %s has not come back.",
			t.Location, advertised, age(t.Duration), down)
	}

	var b strings.Builder
	if t.Policy == config.PolicyV6PreferredFallback || t.Policy == config.PolicyV4PreferredFallback {
		fmt.Fprintf(&b, "🟠 *%s* fell back to %s — policy %s, %s failed", t.Location, advertised, t.Policy, down)
	} else {
		fmt.Fprintf(&b, "🟠 *%s* %s is DOWN — now advertising %s-only", t.Location, down, advertised)
	}
	if strings.TrimSpace(t.Detail) != "" {
		fmt.Fprintf(&b, ". (%s: %s)", down, t.Detail)
	} else {
		b.WriteString(".")
	}
	return b.String()
}

func family(netType *config.NetType) string {
	if netType == nil {
		return "dual-stack"
	}
	return netType.String()
}

// age renders how long a state has lasted, rounded to something a human reads at a glance.
// Anything under a minute is reported as a minute rather than "0m".
func age(d time.Duration) string {
	if d <= 0 {
		return ""
	}
	if d >= time.Hour {
		return fmt.Sprintf(" after %dh%02dm", int(d.Hours()), int(d.Minutes())%60)
	}
	minutes := int(d.Minutes())
	if minutes < 1 {
		minutes = 1
	}
	return fmt.Sprintf(" after %dm", minutes)
}
