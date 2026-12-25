// Package everysecond sends one HTTP request a second to each of a fixed list of URLs and logs
// how each went. The requests exist to guarantee steady traffic: jobs that look for the most
// recent logpush or analytics event need there to always be one.
package everysecond

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

// UserAgent is sent with every request, as the .NET service did.
const UserAgent = "HttpRequestEverySecond"

// maxBody is how much of a response is read before the rest is dropped.
const maxBody = 1 << 20

// Target is one URL to request. Name is how it appears in the log.
type Target struct {
	Name string
	URL  string
}

// Prober requests every target once per Interval.
type Prober struct {
	Logger  *slog.Logger
	Targets []Target
	// Interval is the time between rounds, and Offset where in each interval a round starts:
	// one second and 400ms mean a round at hh:mm:ss.400 of every second.
	Interval time.Duration
	Offset   time.Duration
	// Timeout covers one request, from connecting to the end of the body.
	Timeout time.Duration
	// ConnLifetime is how long connections are reused before new ones are opened.
	ConnLifetime time.Duration
	// NewTransport makes the transport for the next ConnLifetime. Nil means DefaultTransport.
	NewTransport func() *http.Transport

	mu        sync.Mutex
	transport *http.Transport
	born      time.Time
	inFlight  sync.WaitGroup
}

// New returns a Prober for targets, with the timing of the .NET service.
func New(logger *slog.Logger, targets []Target) *Prober {
	return &Prober{
		Logger:       logger,
		Targets:      targets,
		Interval:     time.Second,
		Offset:       400 * time.Millisecond,
		Timeout:      10 * time.Second,
		ConnLifetime: 15 * time.Minute,
	}
}

// DefaultTransport reuses connections and prefers HTTP/2, falling back to HTTP/1.1.
func DefaultTransport() *http.Transport {
	return &http.Transport{
		Proxy:               http.ProxyFromEnvironment,
		DialContext:         (&net.Dialer{Timeout: 10 * time.Second, KeepAlive: 30 * time.Second}).DialContext,
		ForceAttemptHTTP2:   true,
		TLSHandshakeTimeout: 10 * time.Second,
		MaxIdleConnsPerHost: 4,
		IdleConnTimeout:     90 * time.Second,
	}
}

// NextTick is the first moment after now that lies offset into an interval.
func NextTick(now time.Time, interval, offset time.Duration) time.Time {
	tick := now.Truncate(interval).Add(offset)
	if !tick.After(now) {
		tick = tick.Add(interval)
	}
	return tick
}

// advance returns the round after the one that was due at due, and how many rounds were skipped
// because now is already past them (the machine was suspended, or the clock jumped).
func advance(due, now time.Time, interval, offset time.Duration) (time.Time, int) {
	next := due.Add(interval)
	if next.After(now) {
		return next, 0
	}
	skipped := int(now.Sub(next)/interval) + 1
	return NextTick(now, interval, offset), skipped
}

// Run sends a round of requests every Interval until ctx is cancelled, then waits for the
// requests still running, which the cancellation ends. A round never waits for the one before.
func (p *Prober) Run(ctx context.Context) {
	due := NextTick(time.Now(), p.Interval, p.Offset)
	timer := time.NewTimer(time.Until(due))
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			p.inFlight.Wait()
			p.closeTransport()
			return
		case <-timer.C:
		}
		for _, target := range p.Targets {
			p.inFlight.Go(func() { p.probe(ctx, target) })
		}
		now := time.Now()
		var skipped int
		due, skipped = advance(due, now, p.Interval, p.Offset)
		if skipped > 0 {
			p.Logger.Warn("Skipped rounds, the clock moved past them", "skipped", skipped)
		}
		timer.Reset(due.Sub(now))
	}
}

// probe sends one request and logs the outcome.
func (p *Prober) probe(ctx context.Context, target Target) {
	started := time.Now()
	status, err := p.request(ctx, target.URL)
	elapsed := time.Since(started).Milliseconds()
	switch {
	case err == nil:
		// The log collector drops lines that contain "Http Request Done. Status: OK." on the host.
		// Keep that text as it is.
		p.Logger.Info(fmt.Sprintf("[%s] %s Http Request Done. Status: %s. Time: %dms",
			time.Now().UTC().Format("05.0000"), target.Name, StatusName(status), elapsed))
	case ctx.Err() != nil:
		// Shutting down: the request was cut short by us, not by the far end.
	case isTimeout(err):
		p.Logger.Warn("Http Timeout", "target", target.Name, "ms", elapsed, "error", err)
	default:
		p.Logger.Warn("Http Request Failed", "target", target.Name, "ms", elapsed, "error", err)
	}
}

func (p *Prober) request(ctx context.Context, url string) (int, error) {
	ctx, cancel := context.WithTimeout(ctx, p.Timeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return 0, err
	}
	req.Header.Set("User-Agent", UserAgent)
	client := http.Client{Transport: p.currentTransport()}
	resp, err := client.Do(req)
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	if _, err := io.Copy(io.Discard, io.LimitReader(resp.Body, maxBody)); err != nil {
		return 0, err
	}
	return resp.StatusCode, nil
}

// currentTransport returns the transport in use, replacing it once it is ConnLifetime old so
// that connections, and the addresses they were resolved to, do not live for ever.
func (p *Prober) currentTransport() *http.Transport {
	p.mu.Lock()
	defer p.mu.Unlock()
	now := time.Now()
	if p.transport != nil && now.Sub(p.born) < p.ConnLifetime {
		return p.transport
	}
	old := p.transport
	if p.NewTransport != nil {
		p.transport = p.NewTransport()
	} else {
		p.transport = DefaultTransport()
	}
	p.born = now
	if old != nil {
		// Requests already on the old connections have at most Timeout left.
		time.AfterFunc(p.Timeout+time.Second, old.CloseIdleConnections)
	}
	return p.transport
}

func (p *Prober) closeTransport() {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.transport != nil {
		p.transport.CloseIdleConnections()
	}
}

func isTimeout(err error) bool {
	if errors.Is(err, context.DeadlineExceeded) {
		return true
	}
	var netErr net.Error
	return errors.As(err, &netErr) && netErr.Timeout()
}

// StatusName is the status the way the .NET service logged it: the name without spaces, such as
// OK, NotFound or BadGateway, and the number for a status that has no name.
func StatusName(code int) string {
	text := http.StatusText(code)
	if text == "" {
		return strconv.Itoa(code)
	}
	return strings.Map(func(r rune) rune {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') {
			return r
		}
		return -1
	}, text)
}
