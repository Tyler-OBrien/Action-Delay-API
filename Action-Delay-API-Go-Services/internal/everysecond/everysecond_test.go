package everysecond

import (
	"bytes"
	"context"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// logBuffer collects log output from many goroutines.
type logBuffer struct {
	mu  sync.Mutex
	buf bytes.Buffer
}

func (b *logBuffer) Write(p []byte) (int, error) {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.Write(p)
}

func (b *logBuffer) String() string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.buf.String()
}

func (b *logBuffer) count(text string) int { return strings.Count(b.String(), text) }

// site is an HTTPS server that speaks HTTP/2, like the two real targets.
type site struct {
	*httptest.Server
	conns atomic.Int64
}

func newSite(t *testing.T, handler http.HandlerFunc) *site {
	t.Helper()
	s := &site{Server: httptest.NewUnstartedServer(handler)}
	s.EnableHTTP2 = true
	s.Config.ConnState = func(_ net.Conn, state http.ConnState) {
		if state == http.StateNew {
			s.conns.Add(1)
		}
	}
	s.StartTLS()
	t.Cleanup(s.Close)
	return s
}

// newProber returns a Prober that trusts s and runs a round every 100ms.
func newProber(s *site, targets ...Target) (*Prober, *logBuffer) {
	logs := &logBuffer{}
	p := New(slog.New(slog.NewTextHandler(logs, nil)), targets)
	p.Interval = 100 * time.Millisecond
	p.Offset = 40 * time.Millisecond
	p.Timeout = 2 * time.Second
	p.NewTransport = func() *http.Transport {
		transport := DefaultTransport()
		transport.TLSClientConfig = s.Client().Transport.(*http.Transport).TLSClientConfig.Clone()
		return transport
	}
	return p, logs
}

func runFor(p *Prober, d time.Duration) {
	ctx, cancel := context.WithTimeout(context.Background(), d)
	defer cancel()
	p.Run(ctx)
}

func TestNextTick(t *testing.T) {
	base := time.Date(2026, 12, 11, 23, 28, 45, 0, time.UTC)
	cases := []struct {
		name string
		now  time.Time
		want time.Time
	}{
		{"before the offset fires in this second", base.Add(100 * time.Millisecond), base.Add(400 * time.Millisecond)},
		{"exactly on the offset waits for the next", base.Add(400 * time.Millisecond), base.Add(1400 * time.Millisecond)},
		{"after the offset fires in the next second", base.Add(900 * time.Millisecond), base.Add(1400 * time.Millisecond)},
		{"on the second", base, base.Add(400 * time.Millisecond)},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			assert.Equal(t, c.want, NextTick(c.now, time.Second, 400*time.Millisecond))
		})
	}
}

func TestAdvance(t *testing.T) {
	due := time.Date(2026, 12, 11, 23, 28, 45, 400e6, time.UTC)

	next, skipped := advance(due, due.Add(3*time.Millisecond), time.Second, 400*time.Millisecond)
	assert.Equal(t, due.Add(time.Second), next, "an on-time round is followed by the next second's")
	assert.Zero(t, skipped)

	// The machine was suspended for ten minutes: one round now, not six hundred.
	now := due.Add(10*time.Minute + 250*time.Millisecond)
	next, skipped = advance(due, now, time.Second, 400*time.Millisecond)
	assert.Equal(t, 600, skipped)
	assert.True(t, next.After(now))
	assert.LessOrEqual(t, next.Sub(now), time.Second)
	assert.Equal(t, 400*time.Millisecond, time.Duration(next.Nanosecond()))
}

func TestStatusName(t *testing.T) {
	assert.Equal(t, "OK", StatusName(200))
	assert.Equal(t, "NotFound", StatusName(404))
	assert.Equal(t, "BadGateway", StatusName(502))
	assert.Equal(t, "ServiceUnavailable", StatusName(503))
	assert.Equal(t, "TooManyRequests", StatusName(429))
	assert.Equal(t, "520", StatusName(520), "Cloudflare's own statuses have no name")
}

func TestRunRequestsEveryTargetEachRound(t *testing.T) {
	var cloudflare, bunny atomic.Int64
	var userAgent, proto atomic.Value
	s := newSite(t, func(w http.ResponseWriter, r *http.Request) {
		userAgent.Store(r.UserAgent())
		proto.Store(r.Proto)
		if r.URL.Path == "/cf" {
			cloudflare.Add(1)
		} else {
			bunny.Add(1)
		}
		_, _ = w.Write([]byte("ok"))
	})
	p, logs := newProber(s, Target{"Cloudflare", s.URL + "/cf"}, Target{"Bunny", s.URL + "/bunny"})

	runFor(p, 1050*time.Millisecond)

	assert.InDelta(t, 10, cloudflare.Load(), 2)
	assert.Equal(t, cloudflare.Load(), bunny.Load(), "both targets are requested in every round")
	assert.Equal(t, UserAgent, userAgent.Load())
	assert.Equal(t, "HTTP/2.0", proto.Load())
	// Two when all is well. A busy machine opens more, because a round starts before the last one's connection is ready.
	assert.Less(t, s.conns.Load(), cloudflare.Load()+bunny.Load(), "connections are reused, not opened per request")

	// The exact text the log collector's drop rule matches, and the layout of the .NET line.
	assert.Equal(t, int(cloudflare.Load()), logs.count("Cloudflare Http Request Done. Status: OK. Time: "))
	assert.Equal(t, int(bunny.Load()), logs.count("Bunny Http Request Done. Status: OK. Time: "))
	assert.Regexp(t, `msg="\[\d\d\.\d{4}\] Bunny Http Request Done\. Status: OK\. Time: \d+ms"`, logs.String())
	assert.Zero(t, logs.count("level=WARN"))
}

func TestRunDoesNotWaitForSlowResponses(t *testing.T) {
	var fast, slowRunning, slowPeak atomic.Int64
	s := newSite(t, func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/fast" {
			fast.Add(1)
			return
		}
		running := slowRunning.Add(1)
		defer slowRunning.Add(-1)
		for peak := slowPeak.Load(); running > peak && !slowPeak.CompareAndSwap(peak, running); peak = slowPeak.Load() {
		}
		time.Sleep(350 * time.Millisecond)
	})
	p, logs := newProber(s, Target{"Slow", s.URL + "/slow"}, Target{"Fast", s.URL + "/fast"})

	runFor(p, 1050*time.Millisecond)

	assert.InDelta(t, 10, fast.Load(), 2, "a slow target does not hold back the rounds")
	assert.GreaterOrEqual(t, slowPeak.Load(), int64(3), "requests to a slow target overlap")
	assert.Zero(t, logs.count("level=WARN"), "requests cut short by shutdown are not failures")
}

func TestTimeoutIsLoggedAsAFailure(t *testing.T) {
	s := newSite(t, func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-r.Context().Done():
		case <-time.After(2 * time.Second):
		}
	})
	p, logs := newProber(s, Target{"Cloudflare", s.URL})
	p.Timeout = 60 * time.Millisecond

	runFor(p, 500*time.Millisecond)

	assert.GreaterOrEqual(t, logs.count(`level=WARN msg="Http Timeout" target=Cloudflare`), 2)
	assert.Zero(t, logs.count("Http Request Done"))
}

func TestErrorStatusIsNotDroppedAsSuccess(t *testing.T) {
	s := newSite(t, func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusBadGateway)
	})
	p, logs := newProber(s, Target{"Bunny", s.URL})

	runFor(p, 350*time.Millisecond)

	assert.GreaterOrEqual(t, logs.count("Bunny Http Request Done. Status: BadGateway. Time: "), 2)
	assert.Zero(t, logs.count("Status: OK."))
}

func TestConnectionFailureIsLogged(t *testing.T) {
	s := newSite(t, func(http.ResponseWriter, *http.Request) {})
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	require.NoError(t, err)
	closed := "https://" + listener.Addr().String() + "/"
	require.NoError(t, listener.Close())
	p, logs := newProber(s, Target{"Cloudflare", closed})

	runFor(p, 350*time.Millisecond)

	assert.GreaterOrEqual(t, logs.count(`level=WARN msg="Http Request Failed" target=Cloudflare`), 2)
}

func TestConnectionsAreReplacedAfterTheirLifetime(t *testing.T) {
	s := newSite(t, func(http.ResponseWriter, *http.Request) {})
	p, logs := newProber(s, Target{"Cloudflare", s.URL})
	p.ConnLifetime = 250 * time.Millisecond

	runFor(p, 1050*time.Millisecond)

	assert.GreaterOrEqual(t, s.conns.Load(), int64(3), "a new connection after each lifetime")
	assert.LessOrEqual(t, s.conns.Load(), int64(6))
	assert.Zero(t, logs.count("level=WARN"), "replacing connections loses no request")
}

func TestRunStopsPromptlyWithARequestInFlight(t *testing.T) {
	s := newSite(t, func(w http.ResponseWriter, r *http.Request) {
		<-r.Context().Done()
	})
	p, logs := newProber(s, Target{"Cloudflare", s.URL})
	p.Timeout = 30 * time.Second

	started := time.Now()
	runFor(p, 300*time.Millisecond)

	assert.Less(t, time.Since(started), 2*time.Second)
	assert.Zero(t, logs.count("level=WARN"))
}
