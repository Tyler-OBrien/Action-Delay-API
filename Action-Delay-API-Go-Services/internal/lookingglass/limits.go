package lookingglass

import (
	"fmt"
	"net/http"
	"net/netip"
	"time"
)

// The limits. They are constants so that the site, the API's answers and the code cannot disagree.
const (
	runsPerClient       = 15 // a minute
	runsAtOnce          = 3
	testsPerClient      = 3000 // an hour; a test is one location's part of a run, so over 40 runs from everywhere
	runsPerTarget       = 20   // a minute, across all clients
	testsPerSecond      = 20   // across everything: the most that can be aimed at one server
	maxQueue            = 15 * time.Second
	bytesPerLocation    = 5 << 30 // a day
	inFlightWhenCut     = 1 << 20 // may reach a location after it stops reading at its 2 MB cap
	reuseFor            = 10 * time.Second
	keepFor             = time.Hour
	maxStored           = 128 << 20 // bytes of results kept, roughly
	testInterval        = time.Second / testsPerSecond
	minute, hour        = time.Minute, time.Hour
	workerTimeout       = 13 * time.Second // the worker gives up after 10 s
	maxHeadersKept      = 64
	maxResultTextLength = 8 << 10
)

type spend struct {
	at    time.Time
	tests int
}

type clientUse struct {
	runs    []spend // of the last hour
	running int
}

// limiter holds every limit's state. It is not safe for concurrent use: Service locks around it.
type limiter struct {
	clients map[netip.Prefix]*clientUse
	targets map[string][]time.Time
	next    time.Time // when the next test may start
	day     string
	bytes   map[string]int64 // received per location today
}

func newLimiter() *limiter {
	return &limiter{clients: map[netip.Prefix]*clientUse{}, targets: map[string][]time.Time{}, bytes: map[string]int64{}}
}

// take checks every limit for a run of tests locations and, only if all allow it, counts it.
// It returns when the run's first test may start; the others follow testInterval apart.
func (l *limiter) take(now time.Time, client netip.Prefix, target string, tests int) (time.Time, *Error) {
	limited := func(code string, wait time.Duration, format string, args ...any) *Error {
		return &Error{Status: http.StatusTooManyRequests, Code: code, RetryAfter: max(wait, time.Second), Message: fmt.Sprintf(format, args...)}
	}
	use := l.clients[client]
	if use == nil {
		use = &clientUse{}
	}
	if use.running >= runsAtOnce {
		return time.Time{}, limited("limit_running", 5*time.Second, "You have %d checks running; wait for one to finish", use.running)
	}
	recent, spent := 0, 0
	for _, s := range use.runs {
		if now.Sub(s.at) < hour {
			spent += s.tests
		}
		if now.Sub(s.at) < minute {
			recent++
		}
	}
	if recent >= runsPerClient {
		wait := minute - now.Sub(use.runs[len(use.runs)-runsPerClient].at)
		return time.Time{}, limited("limit_minute", wait, "You can start %d checks a minute", runsPerClient)
	}
	if spent+tests > testsPerClient {
		// Wait for enough of the oldest runs to leave the hour
		wait, free := hour, testsPerClient-spent
		for _, s := range use.runs {
			if age := now.Sub(s.at); age < hour {
				if free += s.tests; free >= tests {
					wait = hour - age
					break
				}
			}
		}
		return time.Time{}, limited("limit_hour", wait, "You can use %d locations an hour and have %d left; this check needs %d", testsPerClient, max(testsPerClient-spent, 0), tests)
	}
	hits := l.targets[target]
	for len(hits) > 0 && now.Sub(hits[0]) >= minute {
		hits = hits[1:]
	}
	if len(hits) >= runsPerTarget {
		return time.Time{}, limited("limit_target", minute-now.Sub(hits[0]), "%s has been checked %d times in the last minute, counting everyone", target, runsPerTarget)
	}
	start := now
	if l.next.After(start) {
		start = l.next
	}
	if wait := start.Sub(now); wait > maxQueue {
		return time.Time{}, &Error{Status: http.StatusServiceUnavailable, Code: "busy", RetryAfter: max(wait-maxQueue, time.Second),
			Message: "Too many checks are waiting to run right now"}
	}

	l.next = start.Add(time.Duration(tests) * testInterval)
	l.targets[target] = append(hits, now)
	use.runs = append(use.runs, spend{now, tests})
	use.running++
	l.clients[client] = use
	return start, nil
}

func (l *limiter) finished(client netip.Prefix) {
	if use := l.clients[client]; use != nil && use.running > 0 {
		use.running--
	}
}

func (l *limiter) received(now time.Time, location string, n int64) {
	l.today(now)
	l.bytes[location] += n
}

// spentOut says whether a location has used its bytes for today.
func (l *limiter) spentOut(now time.Time, location string) bool {
	l.today(now)
	return l.bytes[location] >= bytesPerLocation
}

func (l *limiter) today(now time.Time) {
	if day := now.UTC().Format(time.DateOnly); day != l.day {
		l.day = day
		clear(l.bytes)
	}
}

// sweep forgets what no limit looks at any more. Entries are only made for runs that were let
// through, so testsPerSecond bounds how many there can be.
func (l *limiter) sweep(now time.Time) {
	for key, use := range l.clients {
		for len(use.runs) > 0 && now.Sub(use.runs[0].at) >= hour {
			use.runs = use.runs[1:]
		}
		if len(use.runs) == 0 && use.running == 0 {
			delete(l.clients, key)
		}
	}
	for key, hits := range l.targets {
		if now.Sub(hits[len(hits)-1]) >= minute {
			delete(l.targets, key)
		}
	}
}
