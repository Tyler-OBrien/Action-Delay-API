// Package probe measures each location's address families over NATS.
package probe

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"sync"
	"time"

	"golang.org/x/sync/errgroup"

	"action-delay-api-healthchecks/v2/internal/config"
	"action-delay-api-healthchecks/v2/internal/edge"
	"action-delay-api-healthchecks/v2/internal/roster"
)

// maxConcurrentLocations bounds the fan-out so a large roster cannot open a burst of
// requests wide enough to look like the outage we are trying to detect.
const maxConcurrentLocations = 16

// retryDelay separates the two raced rounds. Hysteresis does the real damping; this only
// rides out a momentary blip without stretching past the cycle interval.
const retryDelay = 250 * time.Millisecond

// Sender is the slice of the NATS client the runner needs. Declaring it here rather than
// depending on *edge.Client keeps the racing logic testable without a broker.
type Sender interface {
	HTTP(ctx context.Context, request edge.HTTPRequest, location config.Location) (*edge.HTTPResponse, error)
}

// Runner probes locations one address family at a time.
//
// A NetType.Either probe is useless for this: the edge worker resolves A and AAAA together
// and connects to whichever answers first, so a location with entirely dead IPv6 still comes
// back clean. Every verdict has to come from an explicitly forced family.
type Runner struct {
	sender Sender
	cfg    *config.Roster
	log    *slog.Logger
}

// NewRunner builds a runner.
func NewRunner(sender Sender, cfg *config.Roster, log *slog.Logger) *Runner {
	return &Runner{sender: sender, cfg: cfg, log: log}
}

// FamiliesFor returns the families worth probing for a location. A hard NetType override
// narrows this to one, since the other family is unused by configuration.
func FamiliesFor(location config.Location) []config.NetType {
	if location.NetType != nil {
		switch *location.NetType {
		case config.NetIPv4:
			return []config.NetType{config.NetIPv4}
		case config.NetIPv6:
			return []config.NetType{config.NetIPv6}
		}
	}
	return []config.NetType{config.NetIPv4, config.NetIPv6}
}

// All probes every location concurrently and returns one result each, in input order.
func (r *Runner) All(ctx context.Context, locations []config.Location) []roster.LocationProbe {
	results := make([]roster.LocationProbe, len(locations))

	group, groupCtx := errgroup.WithContext(ctx)
	group.SetLimit(maxConcurrentLocations)
	for i, location := range locations {
		group.Go(func() error {
			results[i] = r.location(groupCtx, location)
			return nil
		})
	}
	_ = group.Wait() // the per-location func never returns an error; failures are results

	return results
}

func (r *Runner) location(ctx context.Context, location config.Location) roster.LocationProbe {
	result := roster.LocationProbe{Location: location}

	// Both families run concurrently: one being slow should not delay the other's verdict.
	var wg sync.WaitGroup
	for _, family := range FamiliesFor(location) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			probed := r.family(ctx, location, family)
			if family == config.NetIPv6 {
				result.IPv6 = probed
			} else {
				result.IPv4 = probed
			}
		}()
	}
	wg.Wait()

	r.log.Debug("probed location", "location", location.Label(),
		"v4", describe(result.IPv4), "v6", describe(result.IPv6))
	return result
}

// family runs one raced round, then a single retry.
func (r *Runner) family(ctx context.Context, location config.Location, family config.NetType) *roster.FamilyProbe {
	result := r.race(ctx, location, family)
	if result.Up || ctx.Err() != nil {
		return result
	}

	select {
	case <-ctx.Done():
		return result
	case <-time.After(retryDelay):
	}
	return r.race(ctx, location, family)
}

// race fires every configured target at once. The first success wins and cancels the rest;
// the family is only down when every one of them failed.
//
// Racing independent providers is what makes a single provider's outage survivable: without
// it, one provider losing AAAA would look like every location losing IPv6 at once.
func (r *Runner) race(ctx context.Context, location config.Location, family config.NetType) *roster.FamilyProbe {
	var targets []config.ProbeTarget
	for _, target := range r.cfg.ProbeTargets {
		if strings.TrimSpace(target.URLFor(family)) != "" {
			targets = append(targets, target)
		}
	}
	if len(targets) == 0 {
		return &roster.FamilyProbe{
			Family: family,
			Error:  fmt.Sprintf("no probe target configured with a %s url", family),
		}
	}

	raceCtx, cancel := context.WithCancel(ctx)
	defer cancel()

	type outcome struct {
		target string
		err    error
	}
	outcomes := make(chan outcome, len(targets))
	for _, target := range targets {
		go func() {
			outcomes <- outcome{target: target.Name, err: r.one(raceCtx, location, target, family)}
		}()
	}

	errs := make([]string, 0, len(targets))
	for range targets {
		got := <-outcomes
		if got.err == nil {
			// Cancelling the losers is the deferred cancel; they discard their own results.
			return &roster.FamilyProbe{Family: family, Up: true, WonBy: got.target}
		}
		errs = append(errs, fmt.Sprintf("%s: %s", got.target, got.err))
	}

	return &roster.FamilyProbe{Family: family, Error: strings.Join(errs, "; ")}
}

// one probes a single target. It returns nil on success, otherwise the reason, and never panics.
func (r *Runner) one(ctx context.Context, location config.Location, target config.ProbeTarget, family config.NetType) error {
	// The outer budget has to outlast the worker's own timeout, or we would report our own
	// impatience as the location's failure.
	timeout := time.Duration(r.cfg.ProbeTimeoutMs)*time.Millisecond + 4*time.Second
	if timeout < 5*time.Second {
		timeout = 5 * time.Second
	}
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()

	timeoutMs := r.cfg.ProbeTimeoutMs
	retries := 1
	reuse, returnBody, returnBodyOnError := true, false, true
	method := edge.MethodGET

	request := edge.HTTPRequest{
		URL: target.URLFor(family),
		Headers: map[string]string{
			"User-Agent": "Action-Delay-API Health Checks",
			"Worker":     location.Label(),
		},
		TimeoutMs:             &timeoutMs,
		RetriesCount:          &retries,
		EnableConnectionReuse: &reuse,
		Method:                &method,
		ReturnBody:            &returnBody,
		ReturnBodyOnError:     &returnBodyOnError,
	}
	request.ApplyLocationDefaults(location)
	// Must come after ApplyLocationDefaults, which would otherwise hand us Either - and an
	// Either probe cannot tell us anything about a single family.
	request.NetType = &family

	response, err := r.sender.HTTP(ctx, request, location)
	switch {
	case errors.Is(err, edge.ErrNoResponders):
		return errors.New("worker not responding on NATS")
	case err != nil:
		return err
	case response.ProxyFailure:
		return fmt.Errorf("proxy failure: %s", response.Info)
	case !response.WasSuccess:
		return fmt.Errorf("request failed: %s", response.Info)
	default:
		return nil
	}
}

func describe(probe *roster.FamilyProbe) string {
	switch {
	case probe == nil:
		return "n/a"
	case probe.Up:
		return "up (" + probe.WonBy + ")"
	default:
		return "DOWN (" + probe.Error + ")"
	}
}
