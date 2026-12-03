package probe_test

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"action-delay-api-healthchecks/v2/internal/config"
	"action-delay-api-healthchecks/v2/internal/edge"
	"action-delay-api-healthchecks/v2/internal/probe"
)

var discardLog = slog.New(slog.NewTextHandler(io.Discard, nil))

// fakeSender stands in for the NATS client so the racing logic is testable without a broker.
type fakeSender struct {
	mu sync.Mutex
	// respond decides each call's outcome from the URL it was given.
	respond func(ctx context.Context, url string) (*edge.HTTPResponse, error)

	calls        atomic.Int32
	seenNetTypes []config.NetType
	seenURLs     []string
	cancelled    atomic.Bool
}

func (f *fakeSender) HTTP(ctx context.Context, request edge.HTTPRequest, _ config.Location) (*edge.HTTPResponse, error) {
	f.calls.Add(1)

	f.mu.Lock()
	if request.NetType != nil {
		f.seenNetTypes = append(f.seenNetTypes, *request.NetType)
	} else {
		// omitDefaults runs inside the real client, so an absent NetType here would mean
		// Either was sent - exactly what must never happen.
		f.seenNetTypes = append(f.seenNetTypes, config.NetEither)
	}
	f.seenURLs = append(f.seenURLs, request.URL)
	f.mu.Unlock()

	return f.respond(ctx, request.URL)
}

func (f *fakeSender) netTypes() []config.NetType {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]config.NetType(nil), f.seenNetTypes...)
}

func ok() (*edge.HTTPResponse, error) { return &edge.HTTPResponse{WasSuccess: true}, nil }

// targets builds n split-host probe targets named t0..tn.
func targets(names ...string) []config.ProbeTarget {
	out := make([]config.ProbeTarget, 0, len(names))
	for _, name := range names {
		out = append(out, config.ProbeTarget{
			Name:  name,
			V4URL: fmt.Sprintf("https://v4.%s.test/", name),
			V6URL: fmt.Sprintf("https://v6.%s.test/", name),
		})
	}
	return out
}

func rosterCfg(probeTargets []config.ProbeTarget) *config.Roster {
	return &config.Roster{ProbeTimeoutMs: 100, ProbeTargets: probeTargets}
}

func TestFamiliesFor(t *testing.T) {
	both := []config.NetType{config.NetIPv4, config.NetIPv6}
	v4, v6 := config.NetIPv4, config.NetIPv6

	assert.Equal(t, both, probe.FamiliesFor(config.Location{Name: "LIS"}))
	assert.Equal(t, []config.NetType{config.NetIPv4}, probe.FamiliesFor(config.Location{Name: "HKG", NetType: &v4}))
	assert.Equal(t, []config.NetType{config.NetIPv6}, probe.FamiliesFor(config.Location{Name: "AMS", NetType: &v6}))
}

func TestRace_FirstSuccessWinsAndNamesTheTarget(t *testing.T) {
	sender := &fakeSender{respond: func(_ context.Context, url string) (*edge.HTTPResponse, error) {
		// bunny answers immediately; tyler stalls long enough to lose.
		if url == "https://v4.tyler.ms/" || url == "https://v4.tyler.test/" || url == "https://v6.tyler.test/" {
			time.Sleep(150 * time.Millisecond)
		}
		return ok()
	}}

	runner := probe.NewRunner(sender, rosterCfg(targets("tyler", "bunny")), discardLog)
	result := runner.All(context.Background(), []config.Location{{Name: "LIS"}})

	require.Len(t, result, 1)
	require.NotNil(t, result[0].IPv4)
	assert.True(t, result[0].IPv4.Up)
	assert.Equal(t, "bunny", result[0].IPv4.WonBy)
	assert.Empty(t, result[0].IPv4.Error, "a winning family carries no error")
}

func TestRace_LosersAreCancelledOnceThereIsAWinner(t *testing.T) {
	sender := &fakeSender{}
	sender.respond = func(ctx context.Context, url string) (*edge.HTTPResponse, error) {
		if url == "https://v4.slow.test/" || url == "https://v6.slow.test/" {
			select {
			case <-ctx.Done():
				sender.cancelled.Store(true)
				return nil, ctx.Err()
			case <-time.After(2 * time.Second):
				return ok()
			}
		}
		return ok()
	}

	runner := probe.NewRunner(sender, rosterCfg(targets("fast", "slow")), discardLog)

	start := time.Now()
	result := runner.All(context.Background(), []config.Location{{Name: "LIS"}})
	elapsed := time.Since(start)

	assert.True(t, result[0].IPv4.Up)
	assert.Less(t, elapsed, time.Second, "the race must not wait for the slow target")
	assert.Eventually(t, sender.cancelled.Load, time.Second, 10*time.Millisecond,
		"the losing target must see its context cancelled")
}

func TestRace_FamilyIsDownOnlyWhenEveryTargetFails(t *testing.T) {
	sender := &fakeSender{respond: func(_ context.Context, url string) (*edge.HTTPResponse, error) {
		return nil, fmt.Errorf("boom from %s", url)
	}}

	runner := probe.NewRunner(sender, rosterCfg(targets("tyler", "bunny")), discardLog)
	result := runner.All(context.Background(), []config.Location{{Name: "LIS"}})

	require.NotNil(t, result[0].IPv4)
	assert.False(t, result[0].IPv4.Up)
	assert.Empty(t, result[0].IPv4.WonBy)
	// Every target's reason is kept: knowing all of them failed the same way is the
	// difference between "the location is gone" and "one provider is broken".
	assert.Contains(t, result[0].IPv4.Error, "tyler: boom")
	assert.Contains(t, result[0].IPv4.Error, "bunny: boom")
}

func TestRace_RetriesTheWholeRaceOnce(t *testing.T) {
	sender := &fakeSender{respond: func(_ context.Context, _ string) (*edge.HTTPResponse, error) {
		return nil, errors.New("nope")
	}}

	runner := probe.NewRunner(sender, rosterCfg(targets("tyler")), discardLog)
	runner.All(context.Background(), []config.Location{{Name: "LIS"}})

	// 1 target x 2 families x 2 rounds.
	assert.Equal(t, int32(4), sender.calls.Load())
}

func TestRace_SucceedingFirstRoundDoesNotRetry(t *testing.T) {
	sender := &fakeSender{respond: func(_ context.Context, _ string) (*edge.HTTPResponse, error) { return ok() }}

	runner := probe.NewRunner(sender, rosterCfg(targets("tyler")), discardLog)
	runner.All(context.Background(), []config.Location{{Name: "LIS"}})

	assert.Equal(t, int32(2), sender.calls.Load(), "one call per family, no retry")
}

func TestProbe_NeverSendsEither(t *testing.T) {
	// The whole reason this service probes per family: an Either probe lets the worker try
	// A and AAAA together and connect to whichever answers, so a dead family looks healthy.
	sender := &fakeSender{respond: func(_ context.Context, _ string) (*edge.HTTPResponse, error) { return ok() }}

	runner := probe.NewRunner(sender, rosterCfg(targets("tyler")), discardLog)
	runner.All(context.Background(), []config.Location{{Name: "LIS"}})

	seen := sender.netTypes()
	assert.NotContains(t, seen, config.NetEither)
	assert.Contains(t, seen, config.NetIPv4)
	assert.Contains(t, seen, config.NetIPv6)
}

func TestProbe_HardOverrideProbesOnlyThatFamily(t *testing.T) {
	v4 := config.NetIPv4
	sender := &fakeSender{respond: func(_ context.Context, _ string) (*edge.HTTPResponse, error) { return ok() }}

	runner := probe.NewRunner(sender, rosterCfg(targets("tyler")), discardLog)
	result := runner.All(context.Background(), []config.Location{{Name: "HKG", NetType: &v4}})

	require.NotNil(t, result[0].IPv4)
	assert.Nil(t, result[0].IPv6, "the overridden-away family is not probed at all")
	assert.Equal(t, []config.NetType{config.NetIPv4}, sender.netTypes())
}

func TestProbe_OneHealthyFamilyDoesNotMaskTheOther(t *testing.T) {
	sender := &fakeSender{respond: func(_ context.Context, url string) (*edge.HTTPResponse, error) {
		if url == "https://v6.tyler.test/" {
			return nil, errors.New("no route to host")
		}
		return ok()
	}}

	runner := probe.NewRunner(sender, rosterCfg(targets("tyler")), discardLog)
	result := runner.All(context.Background(), []config.Location{{Name: "LIS"}})

	assert.True(t, result[0].IPv4.Up)
	assert.False(t, result[0].IPv6.Up)
	assert.Contains(t, result[0].IPv6.Error, "no route to host")
}

func TestProbe_FamilyWithNoConfiguredURLIsReportedDown(t *testing.T) {
	sender := &fakeSender{respond: func(_ context.Context, _ string) (*edge.HTTPResponse, error) { return ok() }}
	v4Only := []config.ProbeTarget{{Name: "tyler", V4URL: "https://v4.tyler.test/"}}

	runner := probe.NewRunner(sender, rosterCfg(v4Only), discardLog)
	result := runner.All(context.Background(), []config.Location{{Name: "LIS"}})

	assert.True(t, result[0].IPv4.Up)
	require.NotNil(t, result[0].IPv6)
	assert.False(t, result[0].IPv6.Up)
	assert.Contains(t, result[0].IPv6.Error, "no probe target configured with a IPv6 url")
}

func TestProbe_NoRespondersGetsItsOwnReason(t *testing.T) {
	// "Nothing is subscribed to this subject" means the worker is not running, which is a
	// different fault from a worker that is merely slow. The operator needs to see which.
	sender := &fakeSender{respond: func(_ context.Context, _ string) (*edge.HTTPResponse, error) {
		return nil, fmt.Errorf("%w on HTTP-LIS", edge.ErrNoResponders)
	}}

	runner := probe.NewRunner(sender, rosterCfg(targets("tyler")), discardLog)
	result := runner.All(context.Background(), []config.Location{{Name: "LIS"}})

	assert.False(t, result[0].IPv4.Up)
	assert.Contains(t, result[0].IPv4.Error, "worker not responding on NATS")
}

func TestProbe_WorkerFailuresAreDistinguished(t *testing.T) {
	tests := []struct {
		name     string
		response *edge.HTTPResponse
		want     string
	}{
		{"proxy failure", &edge.HTTPResponse{ProxyFailure: true, Info: "connect timed out"}, "proxy failure: connect timed out"},
		{"non-success", &edge.HTTPResponse{WasSuccess: false, Info: "HTTP 522"}, "request failed: HTTP 522"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			sender := &fakeSender{respond: func(_ context.Context, _ string) (*edge.HTTPResponse, error) {
				return tt.response, nil
			}}

			runner := probe.NewRunner(sender, rosterCfg(targets("tyler")), discardLog)
			result := runner.All(context.Background(), []config.Location{{Name: "LIS"}})

			assert.False(t, result[0].IPv4.Up)
			assert.Contains(t, result[0].IPv4.Error, tt.want)
		})
	}
}

func TestProbe_RequestCarriesTheLocationAndTargetURL(t *testing.T) {
	sender := &fakeSender{respond: func(_ context.Context, _ string) (*edge.HTTPResponse, error) { return ok() }}

	runner := probe.NewRunner(sender, rosterCfg(targets("tyler")), discardLog)
	runner.All(context.Background(), []config.Location{{Name: "LIS"}})

	sender.mu.Lock()
	defer sender.mu.Unlock()
	assert.Contains(t, sender.seenURLs, "https://v4.tyler.test/")
	assert.Contains(t, sender.seenURLs, "https://v6.tyler.test/")
}

func TestAll_ResultsStayInInputOrder(t *testing.T) {
	// The evaluator matches probes to config by name, but callers still read these
	// positionally in logs; a reordering fan-out would be quietly confusing.
	sender := &fakeSender{respond: func(_ context.Context, url string) (*edge.HTTPResponse, error) {
		return ok()
	}}

	locations := make([]config.Location, 0, 30)
	for i := 0; i < 30; i++ {
		locations = append(locations, config.Location{Name: fmt.Sprintf("LOC%02d", i)})
	}

	runner := probe.NewRunner(sender, rosterCfg(targets("tyler")), discardLog)
	results := runner.All(context.Background(), locations)

	require.Len(t, results, len(locations))
	for i, result := range results {
		assert.Equal(t, locations[i].Name, result.Location.Name)
	}
}

func TestAll_CancelledContextReturnsPromptly(t *testing.T) {
	sender := &fakeSender{respond: func(ctx context.Context, _ string) (*edge.HTTPResponse, error) {
		<-ctx.Done()
		return nil, ctx.Err()
	}}

	ctx, cancel := context.WithCancel(context.Background())
	cancel()

	runner := probe.NewRunner(sender, rosterCfg(targets("tyler")), discardLog)

	done := make(chan []struct{}, 1)
	go func() {
		runner.All(ctx, []config.Location{{Name: "LIS"}})
		done <- nil
	}()

	select {
	case <-done:
	case <-time.After(2 * time.Second):
		t.Fatal("All did not return promptly on a cancelled context")
	}
}
