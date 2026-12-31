package alert_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"action-delay-api-healthchecks/v2/internal/alert"
	"action-delay-api-healthchecks/v2/internal/config"
	"action-delay-api-healthchecks/v2/internal/roster"
)

var discardLog = slog.New(slog.NewTextHandler(io.Discard, nil))

func netPtr(n config.NetType) *config.NetType { return &n }

func TestRender_NodeDown(t *testing.T) {
	tests := []struct {
		name     string
		in       roster.Transition
		contains []string
	}{
		{
			"every family failed",
			roster.Transition{
				Kind: roster.KindNodeDown, Location: "LAX",
				Detail: "v4: tyler: timeout. v6: tyler: no route",
			},
			[]string{"🔴 *LAX* is DOWN", "every probed family failed", "v4: tyler: timeout", "Removed from the roster."},
		},
		{
			"pinned by config",
			roster.Transition{Kind: roster.KindNodeDown, Location: "HKG", ConfigPinned: true, Detail: "v4: timeout"},
			[]string{"🔴 *HKG* is DOWN", "pinned to a single family by config", "Not falling back (config override)"},
		},
		{
			"no detail available",
			roster.Transition{Kind: roster.KindNodeDown, Location: "LAX"},
			[]string{"🔴 *LAX* is DOWN", "Removed from the roster."},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := alert.Render(tt.in)
			for _, want := range tt.contains {
				assert.Contains(t, got, want)
			}
		})
	}
}

func TestRender_FamilyDownDependsOnPolicy(t *testing.T) {
	tests := []struct {
		name     string
		in       roster.Transition
		contains []string
		absent   string
	}{
		{
			"auto policy reports the family as down",
			roster.Transition{
				Kind: roster.KindFamilyDown, Location: "LAX", Policy: config.PolicyAuto,
				Family: netPtr(config.NetIPv6), AdvertisedNetType: netPtr(config.NetIPv4),
				Detail: "all targets failed",
			},
			[]string{"🟠 *LAX* IPv6 is DOWN", "now advertising IPv4-only", "(IPv6: all targets failed)"},
			"fell back",
		},
		{
			"preference policy reports a fallback",
			roster.Transition{
				Kind: roster.KindFamilyDown, Location: "AMS", Policy: config.PolicyV6PreferredFallback,
				Family: netPtr(config.NetIPv6), AdvertisedNetType: netPtr(config.NetIPv4),
			},
			[]string{"🟠 *AMS* fell back to IPv4", "policy V6PreferredFallback", "IPv6 failed"},
			"is DOWN",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			got := alert.Render(tt.in)
			for _, want := range tt.contains {
				assert.Contains(t, got, want)
			}
			assert.NotContains(t, got, tt.absent)
		})
	}
}

func TestRender_RecoveryIncludesHowLongItWasBroken(t *testing.T) {
	tests := []struct {
		name     string
		in       roster.Transition
		contains string
	}{
		{
			"minutes",
			roster.Transition{Kind: roster.KindNodeRecovered, Location: "LAX", Duration: 22 * time.Minute},
			"back in the roster after 22m.",
		},
		{
			"hours and minutes",
			roster.Transition{Kind: roster.KindNodeRecovered, Location: "LAX", Duration: 3*time.Hour + 7*time.Minute},
			"after 3h07m",
		},
		{
			// A sub-minute outage reads better as "1m" than "0m".
			"under a minute rounds up",
			roster.Transition{Kind: roster.KindNodeRecovered, Location: "LAX", Duration: 20 * time.Second},
			"after 1m",
		},
		{
			"unknown duration is simply omitted",
			roster.Transition{Kind: roster.KindNodeRecovered, Location: "LAX"},
			"back in the roster.",
		},
		{
			"family recovery names the family",
			roster.Transition{
				Kind: roster.KindFamilyRecovered, Location: "AMS",
				Family: netPtr(config.NetIPv6), Duration: 14 * time.Minute,
			},
			"🟢 *AMS* IPv6 recovered — back to its configured norm after 14m.",
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			assert.Contains(t, alert.Render(tt.in), tt.contains)
		})
	}
}

func TestRender_BreakOpenRepeatSaysStill(t *testing.T) {
	repeat := alert.Render(roster.Transition{
		Kind: roster.KindBreakOpen, Location: "PDX", Detail: "the local NATS connection is not open",
		Duration: 2 * time.Hour, Repeat: true,
	})
	assert.Contains(t, repeat, "BROKEN OPEN STILL after 2h00m")

	// The first one carries a duration too - it just does not claim to be a repeat.
	first := alert.Render(roster.Transition{
		Kind: roster.KindBreakOpen, Location: "PDX", Detail: "the local NATS connection is not open",
		Duration: time.Minute,
	})
	assert.Contains(t, first, "*PDX* BROKEN OPEN —")
	assert.NotContains(t, first, "STILL")
}

func TestRender_RepeatsReadAsStillBroken(t *testing.T) {
	// "is DOWN ... Removed from the roster" reads wrongly on the fifth repeat.
	down := alert.Render(roster.Transition{
		Kind: roster.KindNodeDown, Location: "LAX", Duration: 90 * time.Minute, Repeat: true,
	})
	assert.Contains(t, down, "🔴 *LAX* is STILL DOWN after 1h30m")
	assert.NotContains(t, down, "Removed from the roster")

	narrowed := alert.Render(roster.Transition{
		Kind: roster.KindFamilyDown, Location: "SIN", Duration: 3 * time.Hour, Repeat: true,
		Family: netPtr(config.NetIPv6), AdvertisedNetType: netPtr(config.NetIPv4),
	})
	assert.Contains(t, narrowed, "🟠 *SIN* is STILL IPv4-only after 3h00m")
	assert.Contains(t, narrowed, "IPv6 has not come back")
}

func TestSummarize_RepeatsMergeWithFreshReports(t *testing.T) {
	// Repeats carry the same Kind, so they group with new failures instead of splitting the
	// same locations across two lines depending on how long each has been broken.
	got := alert.Summarize("PDX", []roster.Transition{
		{Kind: roster.KindNodeDown, Location: "LAX", Duration: 3 * time.Hour, Repeat: true},
		{Kind: roster.KindNodeDown, Location: "CDG"},
		{Kind: roster.KindFamilyDown, Location: "SIN", Duration: 5 * time.Hour, Repeat: true},
	})

	assert.Contains(t, got, "🔴 down (2): LAX, CDG")
	assert.Contains(t, got, "🟠 single-family (1): SIN — after 5h00m")
	assert.NotContains(t, got, "still broken", "no separate group for repeats")
	// Ages differ within the down group, so no shared suffix is claimed.
	assert.NotContains(t, got, "down (2): LAX, CDG — after")
}

func TestSummarize_RepeatOnlyCycleLooksLikeAnyOther(t *testing.T) {
	// The hourly nag should read the same as the original report, just older.
	got := alert.Summarize("PDX", []roster.Transition{
		{Kind: roster.KindNodeDown, Location: "LAX", Duration: 3 * time.Hour, Repeat: true},
		{Kind: roster.KindNodeDown, Location: "CDG", Duration: 3 * time.Hour, Repeat: true},
	})

	assert.Equal(t, "*PDX*\n🔴 down (2): LAX, CDG — after 3h00m", got)
}

func TestRender_BreakOpenPointsAtTheRightHost(t *testing.T) {
	// The whole point of this message is to stop someone paging the edge team when the fault
	// is on this machine.
	got := alert.Render(roster.Transition{
		Kind: roster.KindBreakOpen, Location: "PDX",
		Detail: "38/42 locations failing every probed family (over 80%)", Affected: 38, Total: 42,
	})

	assert.Contains(t, got, "🚨 *PDX* BROKEN OPEN")
	assert.Contains(t, got, "38/42 locations failing")
	assert.Contains(t, got, "state frozen")
	assert.Contains(t, got, "Investigate this host, not the edge.")
}

func TestRender_BreakOpenCleared(t *testing.T) {
	got := alert.Render(roster.Transition{Kind: roster.KindBreakOpenClear, Location: "PDX", Affected: 41, Total: 42})
	assert.Equal(t, "✅ *PDX* recovered — 41/42 reachable, resuming normal roster evaluation.", got)
}

func TestRender_NilFamilyReadsAsDualStack(t *testing.T) {
	got := alert.Render(roster.Transition{Kind: roster.KindFamilyRecovered, Location: "LAX"})
	assert.Contains(t, got, "*LAX* dual-stack recovered")
}

func TestSummarize_GroupsInsteadOfEnumerating(t *testing.T) {
	// The point of the rework: a cycle with twelve things happening should fit on a phone,
	// not scroll for a page. Per-location failure text lives in the journal and at
	// /internal/locations.
	transitions := []roster.Transition{
		{Kind: roster.KindNodeDown, Location: "LAX", Detail: "v4: tyler: timeout. v6: tyler: timeout"},
		{Kind: roster.KindNodeDown, Location: "CDG", Detail: "v4: bunny: HTTP 522"},
		{Kind: roster.KindFamilyDown, Location: "SIN", Family: netPtr(config.NetIPv6)},
		{Kind: roster.KindFamilyRecovered, Location: "HKG", Family: netPtr(config.NetIPv6)},
	}

	got := alert.Summarize("PDX", transitions)

	assert.Equal(t, 4, strings.Count(got, "\n")+1, "one header plus one line per group")
	assert.Contains(t, got, "*PDX*")
	assert.Contains(t, got, "🔴 down (2): LAX, CDG")
	assert.Contains(t, got, "🟠 single-family (1): SIN")
	assert.Contains(t, got, "🟢 recovered (1): HKG")
	assert.NotContains(t, got, "timeout", "per-location failure detail is not in the summary")
	assert.NotContains(t, got, "HTTP 522")
}

func TestSummarize_StaysOneMessageForAWholeFleet(t *testing.T) {
	transitions := make([]roster.Transition, 0, 61)
	for i := 0; i < 61; i++ {
		transitions = append(transitions, roster.Transition{
			Kind: roster.KindNodeDown, Location: fmt.Sprintf("LOC%02d", i),
			Detail: "v4: tyler: worker not responding on NATS",
		})
	}

	got := alert.Summarize("PDX", transitions)

	assert.Equal(t, 2, strings.Count(got, "\n")+1, "61 transitions still render as two lines")
	assert.Contains(t, got, "🔴 down (61):")
	assert.Less(t, len(got), 600, "a fleet-wide event must not produce a wall of text")
}

func TestSummarize_KeepsBreakOpenInFull(t *testing.T) {
	// This one is a single host-level line already, and every word of it is actionable.
	got := alert.Summarize("PDX", []roster.Transition{
		{Kind: roster.KindBreakOpen, Location: "PDX", Detail: "49/61 locations failing every probed family (over 80%)"},
		{Kind: roster.KindNodeDown, Location: "LAX"},
	})

	assert.Contains(t, got, "🚨 *PDX* BROKEN OPEN")
	assert.Contains(t, got, "Investigate this host, not the edge.")
	assert.Contains(t, got, "🔴 down (1): LAX")
}

func TestSummarize_SharedAgeIsKeptOnce(t *testing.T) {
	got := alert.Summarize("PDX", []roster.Transition{
		{Kind: roster.KindNodeDown, Location: "LAX", Duration: 2 * time.Hour, Repeat: true},
		{Kind: roster.KindNodeDown, Location: "CDG", Duration: 2 * time.Hour, Repeat: true},
	})
	assert.Contains(t, got, "🔴 down (2): LAX, CDG — after 2h00m")

	// Differing ages collapse rather than picking one arbitrarily.
	mixed := alert.Summarize("PDX", []roster.Transition{
		{Kind: roster.KindNodeDown, Location: "LAX", Duration: 2 * time.Hour, Repeat: true},
		{Kind: roster.KindNodeDown, Location: "CDG", Duration: 9 * time.Minute, Repeat: true},
	})
	assert.Contains(t, mixed, "🔴 down (2): LAX, CDG")
	assert.NotContains(t, mixed, "after")
}

func TestEmit_BatchesAllTransitionsIntoOnePost(t *testing.T) {
	// Twenty simultaneous transitions as twenty posts is unreadable and runs straight into
	// Slack's rate limit.
	var posts atomic.Int32
	var body struct {
		Text     string `json:"text"`
		Username string `json:"username"`
	}

	slackServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		posts.Add(1)
		require.NoError(t, json.NewDecoder(r.Body).Decode(&body))
		w.WriteHeader(http.StatusOK)
	}))
	defer slackServer.Close()

	alerter := alert.New(
		alert.NewSlackWithClient(slackServer.Client()),
		&config.Config{LocationName: "PDX", Slack: config.SlackConfig{WebhookURL: slackServer.URL}},
		discardLog,
	)

	require.NoError(t, alerter.Emit(context.Background(), []roster.Transition{
		{Kind: roster.KindNodeDown, Location: "LAX"},
		{Kind: roster.KindNodeDown, Location: "CDG"},
		{Kind: roster.KindBreakOpenClear, Location: "PDX", Affected: 40, Total: 42},
	}))

	assert.Equal(t, int32(1), posts.Load())
	assert.Contains(t, body.Text, "LAX")
	assert.Contains(t, body.Text, "CDG")
	assert.Contains(t, body.Text, "resuming normal roster evaluation")
	assert.Equal(t, "PDX", body.Username, "the username identifies which machine alerted")
}

func TestEmit_NoTransitionsPostsNothing(t *testing.T) {
	var posts atomic.Int32
	slackServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		posts.Add(1)
	}))
	defer slackServer.Close()

	alerter := alert.New(alert.NewSlackWithClient(slackServer.Client()),
		&config.Config{Slack: config.SlackConfig{WebhookURL: slackServer.URL}}, discardLog)

	require.NoError(t, alerter.Emit(context.Background(), nil))
	assert.Zero(t, posts.Load())
}

func TestEmit_WithoutAWebhookIsLogOnly(t *testing.T) {
	alerter := alert.New(alert.NewSlack(), &config.Config{LocationName: "PDX"}, discardLog)
	assert.NoError(t, alerter.Emit(context.Background(),
		[]roster.Transition{{Kind: roster.KindNodeDown, Location: "LAX"}}),
		"no webhook is not a delivery failure - there is nothing to deliver to")
}

func TestEmit_SlackFailureDoesNotPropagate(t *testing.T) {
	// A cycle must not fail because Slack is having a bad day.
	slackServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer slackServer.Close()

	alerter := alert.New(alert.NewSlackWithClient(slackServer.Client()),
		&config.Config{LocationName: "PDX", Slack: config.SlackConfig{WebhookURL: slackServer.URL}}, discardLog)

	// Reported, not swallowed: the caller holds the batch and retries next cycle.
	assert.Error(t, alerter.Emit(context.Background(),
		[]roster.Transition{{Kind: roster.KindNodeDown, Location: "LAX"}}))
}

func TestSlack_RetriesTransientFailures(t *testing.T) {
	var attempts atomic.Int32
	slackServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if attempts.Add(1) < 2 {
			w.WriteHeader(http.StatusTooManyRequests)
			return
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer slackServer.Close()

	err := alert.NewSlackWithClient(slackServer.Client()).
		Post(context.Background(), slackServer.URL, "hello", "PDX")

	require.NoError(t, err)
	assert.Equal(t, int32(2), attempts.Load())
}

func TestSlack_GivesUpAfterTheRetryBudget(t *testing.T) {
	var attempts atomic.Int32
	slackServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		attempts.Add(1)
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer slackServer.Close()

	err := alert.NewSlackWithClient(slackServer.Client()).
		Post(context.Background(), slackServer.URL, "hello", "PDX")

	require.Error(t, err)
	assert.Contains(t, err.Error(), "after 3 attempts")
	assert.Equal(t, int32(3), attempts.Load(), "a short budget: probing is blocked while we try")
}

func TestSlack_DoesNotRetryPermanentFailures(t *testing.T) {
	// A revoked webhook fails identically every time; spending the budget on it only delays
	// the probe loop.
	for _, status := range []int{http.StatusNotFound, http.StatusBadRequest, http.StatusForbidden} {
		t.Run(http.StatusText(status), func(t *testing.T) {
			var attempts atomic.Int32
			slackServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				attempts.Add(1)
				w.WriteHeader(status)
			}))
			defer slackServer.Close()

			err := alert.NewSlackWithClient(slackServer.Client()).
				Post(context.Background(), slackServer.URL, "hello", "PDX")

			require.Error(t, err)
			assert.Equal(t, int32(1), attempts.Load())
		})
	}
}

type refusedTransport struct{}

func (refusedTransport) RoundTrip(*http.Request) (*http.Response, error) {
	return nil, errors.New("connection refused")
}

func TestSlack_ErrorsLeaveTheAddressOut(t *testing.T) {
	for name, c := range map[string]struct{ address, want string }{
		"no connection":  {"https://hooks.example/services/secret", "connection refused"},
		"not an address": {"https://hooks.example/services/secret\n", "not valid"},
	} {
		t.Run(name, func(t *testing.T) {
			err := alert.NewSlackWithClient(&http.Client{Transport: refusedTransport{}}).Post(t.Context(), c.address, "hello", "PDX")
			require.ErrorContains(t, err, c.want)
			assert.NotContains(t, err.Error(), "secret")
		})
	}
}

func TestSlack_StopsOnContextCancellation(t *testing.T) {
	slackServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer slackServer.Close()

	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	err := alert.NewSlackWithClient(slackServer.Client()).Post(ctx, slackServer.URL, "hello", "PDX")
	require.Error(t, err)
}
