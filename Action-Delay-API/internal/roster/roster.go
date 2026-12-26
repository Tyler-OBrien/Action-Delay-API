// Package roster knows the health of each location, as the health check service sees it.
package roster

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"sync/atomic"
	"time"
)

const (
	refreshEvery = 30 * time.Second
	timeout      = 3 * time.Second
	keepFor      = 5 * time.Minute // when no source answers
)

// Location is the health of one location, in the form the API gives it.
type Location struct {
	Health   string     `json:"health"`
	Disabled bool       `json:"disabled"`
	SinceUTC *time.Time `json:"sinceUtc,omitempty"`
	IPv4Up   *bool      `json:"ipv4Up,omitempty"`
	IPv6Up   *bool      `json:"ipv6Up,omitempty"`
	Producer string     `json:"producer,omitempty"` // the server whose health checks these are
}

// Roster reads the health in the background, so that no request waits for it.
type Roster struct {
	urls    []string
	http    *http.Client
	current atomic.Pointer[reading]
}

type reading struct {
	locations map[string]*Location // by lower-case name
	at        time.Time
}

// New returns a Roster that asks the first of these addresses that answers.
func New(urls []string) *Roster {
	return &Roster{urls: urls, http: &http.Client{Timeout: timeout}}
}

// Run reads the health now and every 30 seconds until ctx ends.
func (r *Roster) Run(ctx context.Context) {
	ticker := time.NewTicker(refreshEvery)
	defer ticker.Stop()
	for {
		if err := r.Refresh(ctx); err != nil && ctx.Err() == nil {
			slog.Warn("Could not read the health of the locations", "error", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

// Refresh asks the addresses in order until one has an answer.
func (r *Roster) Refresh(ctx context.Context) error {
	var failures []error
	for _, url := range r.urls {
		locations, err := r.fetch(ctx, url)
		if err == nil {
			r.current.Store(&reading{locations, time.Now()})
			return nil
		}
		failures = append(failures, fmt.Errorf("%s: %w", url, err))
	}
	return errors.Join(failures...)
}

// Get returns a location's health, or nil when it isn't known.
func (r *Roster) Get(location string) *Location {
	current := r.current.Load()
	if current == nil || time.Since(current.at) > keepFor {
		return nil
	}
	return current.locations[strings.ToLower(location)]
}

func (r *Roster) fetch(ctx context.Context, url string) (map[string]*Location, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	response, err := r.http.Do(request)
	if err != nil {
		return nil, errors.Unwrap(err) // the address is added by Refresh
	}
	defer response.Body.Close()
	if response.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("HTTP %d", response.StatusCode)
	}
	type family struct{ Up bool }
	var answer struct {
		Status, Producer string
		Locations        []struct {
			Name        string
			Disabled    bool
			Diagnostics *struct {
				Health     string
				SinceUTC   *time.Time
				IPv4, IPv6 *family
			}
		}
	}
	if err := json.NewDecoder(response.Body).Decode(&answer); err != nil {
		return nil, err
	}
	// Right after its start, or when nearly every location looks down, the service itself says
	// that its verdicts mean nothing.
	if answer.Status == "Warming" || answer.Status == "BrokenOpen" {
		return nil, fmt.Errorf("status is %s", answer.Status)
	}
	locations := make(map[string]*Location, len(answer.Locations))
	for _, location := range answer.Locations {
		if location.Diagnostics == nil || location.Diagnostics.Health == "" {
			continue
		}
		health := &Location{Health: location.Diagnostics.Health, Disabled: location.Disabled,
			SinceUTC: location.Diagnostics.SinceUTC, Producer: answer.Producer}
		if ipv4 := location.Diagnostics.IPv4; ipv4 != nil {
			health.IPv4Up = &ipv4.Up
		}
		if ipv6 := location.Diagnostics.IPv6; ipv6 != nil {
			health.IPv6Up = &ipv6.Up
		}
		locations[strings.ToLower(location.Name)] = health
	}
	return locations, nil
}
