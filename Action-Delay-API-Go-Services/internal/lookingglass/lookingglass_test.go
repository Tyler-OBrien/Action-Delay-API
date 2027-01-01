package lookingglass

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"os"
	"regexp"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/nats-io/nats.go"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// workers answers for every location. With no answer set it is a worker that has the rules and
// takes 50 ms.
type workers struct {
	mu     sync.Mutex
	asked  []asked
	answer func(ctx context.Context, subject string, request []byte) (string, error)
}

type asked struct {
	at      time.Time
	subject string
	request string
}

const (
	refusedPing = `{"Public":true,"FailureKind":"refused"}`
	okHTTP      = `{"Public":true,"StatusCode":200,"Headers":{"server":"x"},"Protocol":"HTTP/2.0","RemoteIP":"192.0.2.1","BytesRead":2097152,"BodyCut":"size","Timings":{"DnsMs":1,"ConnectMs":2,"TlsMs":3,"TtfbMs":4,"BodyMs":100}}`
	okPing      = `{"Public":true,"WasSuccess":true,"Sent":4,"Received":4,"ResponseTimeMsAvg":7,"ResponseTimeMsMin":5,"ResponseTimeMsMax":9,"RemoteIP":"192.0.2.1"}`
	okDNS       = `{"Public":true,"ResponseCode":"NoError","ResponseTimeMs":3.5,"Answers":[{"DomainName":"example.com.","RecordType":"A","TTL":60,"Value":"192.0.2.1"}]}`
)

func (w *workers) Ask(ctx context.Context, subject string, request, reply any) error {
	body, err := json.Marshal(request)
	if err != nil {
		return err
	}
	if strings.Contains(string(body), `"Hostname":""`) { // the check for the rules
		if w.answer != nil {
			if text, err := w.answer(ctx, subject, body); err != nil || text != "" {
				return errors.Join(err, json.Unmarshal([]byte(text), reply))
			}
		}
		return json.Unmarshal([]byte(refusedPing), reply)
	}
	w.mu.Lock()
	w.asked = append(w.asked, asked{time.Now(), subject, string(body)})
	w.mu.Unlock()
	time.Sleep(50 * time.Millisecond)
	if w.answer != nil {
		if text, err := w.answer(ctx, subject, body); err != nil {
			return err
		} else if text != "" {
			return json.Unmarshal([]byte(text), reply)
		}
	}
	return json.Unmarshal([]byte(map[string]string{"HTTP": okHTTP, "PING": okPing, "DNS-": okDNS}[subject[:4]]), reply)
}

func (w *workers) sent() []asked {
	w.mu.Lock()
	defer w.mu.Unlock()
	return append([]asked{}, w.asked...)
}

// lists stands in for the two services the fleet is read from.
type lists struct{ locations, roster string }

func (l *lists) RoundTrip(r *http.Request) (*http.Response, error) {
	body := l.locations
	if r.URL.Host == "roster" {
		body = l.roster
	}
	if body == "" {
		return nil, errors.New("connection refused")
	}
	return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body)), Request: r}, nil
}

// listsOf makes n locations, L00 and on, around the equator. Every fifth has no IPv6.
func listsOf(n int) *lists {
	var locations, roster []string
	for i := range n {
		region := Regions[i%len(Regions)].Code
		locations = append(locations, fmt.Sprintf(`{"locationName":"L%02d","friendlyLocationName":"Place %d","friendlyRegionName":%q,"provider":"P","asn":64500,"locationLatitude":0,"locationLongitude":%d,"enabled":true}`, i, i, region, i*5))
		roster = append(roster, fmt.Sprintf(`{"Name":"L%02d","Disabled":false,"Diagnostics":{"IPv6":{"Up":%t}}}`, i, i%5 != 0))
	}
	return &lists{`{"data":[` + strings.Join(locations, ",") + `]}`, `{"Locations":[` + strings.Join(roster, ",") + `]}`}
}

func newSite(t *testing.T, w *workers, l *lists, change func(*Options)) *Site {
	t.Helper()
	o := Options{Asker: w, LocationsURL: "http://locations/", RosterURL: "http://roster/", PublicURL: "https://probe.test", Contact: "https://contact.test/",
		BlockedDomains: []string{"ours.example"}, BlockedTargets: []string{"198.41.0.0/24"}, GraphQL: true, Logger: slog.New(slog.DiscardHandler)}
	if change != nil {
		change(&o)
	}
	site, err := New(o)
	require.NoError(t, err)
	site.Fleet.http = &http.Client{Transport: l}
	site.Fleet.Refresh(t.Context())
	return site
}

func client(n int) netip.Addr { return netip.AddrFrom4([4]byte{203, 0, byte(n >> 8), byte(n)}) }

func httpCheck(target string, locations ...string) Request {
	return Request{Type: "http", Target: target, Locations: locations}
}

func code(err error) string {
	var e *Error
	if errors.As(err, &e) {
		return e.Code
	}
	return fmt.Sprint(err)
}

func TestNormalize(t *testing.T) {
	for _, c := range []struct {
		in                 Request
		target, host, fail string
	}{
		{in: httpCheck("example.com"), target: "https://example.com/", host: "example.com"},
		{in: httpCheck(" HTTP://Example.COM:80/a?b=c#frag "), target: "http://example.com/a?b=c", host: "example.com"},
		{in: httpCheck("https://example.com:443"), target: "https://example.com/", host: "example.com"},
		{in: httpCheck("http://example.com:443/"), target: "http://example.com:443/", host: "example.com"},
		{in: httpCheck("https://bücher.example/ü"), target: "https://xn--bcher-kva.example/%C3%BC", host: "xn--bcher-kva.example"},
		{in: httpCheck("http://[2606:4700:0::1111]/"), target: "http://[2606:4700::1111]/", host: "2606:4700::1111"},
		{in: httpCheck("1.1.1.1/x"), target: "https://1.1.1.1/x", host: "1.1.1.1"},
		{in: Request{Type: "DNS", Target: "_dmarc.Example.com.", Record: "txt"}, target: "_dmarc.example.com", host: "_dmarc.example.com"},
		{in: Request{Type: "dns", Target: "com", Record: "NS"}, target: "com", host: "com"},
		{in: Request{Type: "dns", Target: "1.2.3.4", Record: "PTR"}, target: "4.3.2.1.in-addr.arpa", host: "4.3.2.1.in-addr.arpa"},
		{in: Request{Type: "ping", Target: "example.com", IPVersion: 6}, target: "example.com", host: "example.com"},
		{in: Request{Type: "ping", Target: "::ffff:1.1.1.1", IPVersion: 4}, target: "1.1.1.1", host: "1.1.1.1"},

		{in: httpCheck(""), fail: "Enter a target"},
		{in: httpCheck("ftp://example.com"), fail: "http://"},
		{in: httpCheck("javascript:alert(1)"), fail: "valid"},
		{in: httpCheck("https://user:pw@example.com"), fail: "password"},
		{in: httpCheck("https://example.com:8080"), fail: "80 and 443"},
		{in: httpCheck("https://example.com:"), target: "https://example.com/", host: "example.com"},
		{in: httpCheck("https://localhost"), fail: "domain"},
		{in: httpCheck("https://127.0.0.1"), fail: "public"},
		{in: httpCheck("https://127。0。0。1"), fail: "public"},
		{in: httpCheck("https://127.1"), fail: "not a valid"},
		{in: httpCheck("https://2130706433"), fail: "domain"},
		{in: httpCheck("https://0x7f.1"), fail: "not a valid"},
		{in: httpCheck("https://[::1]"), fail: "public"},
		{in: httpCheck("https://[::ffff:10.0.0.1]"), fail: "public"},
		{in: httpCheck("https://[64:ff9b::a00:1]"), fail: "public"},
		{in: httpCheck("https://[2002:a00:1::]"), fail: "public"},
		{in: httpCheck("https://[fe80::1%25eth0]"), fail: "public"},
		{in: httpCheck("https://100.100.100.100"), fail: "public"},
		{in: httpCheck("https://169.254.169.254"), fail: "public"},
		{in: httpCheck("https://exa mple.com"), fail: "valid"},
		{in: httpCheck("https://example.com/" + strings.Repeat("a", 2048)), fail: "longer"},
		{in: Request{Type: "http", Target: "example.com", Method: "POST"}, fail: "GET, HEAD"},
		{in: Request{Type: "http", Target: "example.com", Packets: 3}, fail: "packets only applies"},
		{in: Request{Type: "http", Target: "1.1.1.1", IPVersion: 6}, fail: "not an IPv6"},
		{in: Request{Type: "http", Target: "example.com", IPVersion: 5}, fail: "4 or 6"},
		{in: Request{Type: "dns", Target: "example.com", Record: "ANY"}, fail: "record"},
		{in: Request{Type: "dns", Target: "example.com", Resolver: "10.0.0.1"}, fail: "resolver"},
		{in: Request{Type: "dns", Target: "1.2.3.4"}, fail: "PTR"},
		{in: Request{Type: "dns", Target: "10.0.0.1", Record: "PTR"}, fail: "public"},
		{in: Request{Type: "dns", Target: "a..b"}, fail: "valid"},
		{in: Request{Type: "ping", Target: "example.com", Packets: 11}, fail: "1 to 10"},
		{in: Request{Type: "ping", Target: "example.com", Packets: -1}, fail: "1 to 10"},
		{in: Request{Type: "traceroute", Target: "example.com"}, fail: "type must be"},
	} {
		clean, host, err := normalize(c.in)
		if c.fail != "" {
			assert.ErrorContains(t, err, c.fail, "%+v", c.in)
			continue
		}
		if assert.NoError(t, err, "%+v", c.in) {
			assert.Equal(t, c.target, clean.Target)
			assert.Equal(t, c.host, host)
		}
	}
}

func TestTargetKey(t *testing.T) {
	for host, want := range map[string]string{
		"a.b.example.co.uk": "example.co.uk", "example.com": "example.com", "com": "com",
		"1.1.1.1": "1.1.1.1/32", "2606:4700::1": "2606:4700::/64", "4.3.2.1.in-addr.arpa": "1.in-addr.arpa",
	} {
		assert.Equal(t, want, targetKey(host), host)
	}
}

func TestBlockList(t *testing.T) {
	b, err := newBlockList([]string{"Ours.example"}, []string{"198.41.0.0/24", "2606:4700::/32"})
	require.NoError(t, err)
	for _, host := range []string{"ours.example", "deep.www.ours.example", "198.41.0.9", "2606:4700::1"} {
		assert.Equal(t, "blocked", code(b.check(host)), host)
	}
	for _, host := range []string{"notours.example", "ours.example.com", "198.41.1.9"} {
		assert.NoError(t, b.check(host), host)
	}
	_, err = newBlockList(nil, []string{"198.41.0.9"})
	assert.Error(t, err, "a typo in the list must stop the service, not leave a hole")
}

func TestClientLimits(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		site := newSite(t, &workers{}, listsOf(60), nil)
		start := func(who netip.Addr, i int, locations ...string) error {
			_, err := site.Start(who, httpCheck(fmt.Sprintf("https://site%d.example/", i), locations...))
			return err
		}
		me := client(1)
		require.NoError(t, start(me, 0, "L01"))
		require.NoError(t, start(me, 1, "L01"))
		require.NoError(t, start(me, 2, "L01"))
		assert.Equal(t, "limit_running", code(start(me, 3, "L01")))
		for i := 3; i < 15; i++ {
			time.Sleep(time.Second)
			require.NoError(t, start(me, i, "L01"))
		}
		time.Sleep(time.Second)
		err := start(me, 15, "L01")
		assert.Equal(t, "limit_minute", code(err))
		assert.Equal(t, 47*time.Second, err.(*Error).RetryAfter)
		assert.NoError(t, start(client(2), 16, "L01"), "somebody else is not held back")

		// The wait it names is right
		time.Sleep(err.(*Error).RetryAfter)
		for i := 17; i < 66; i++ { // 49 of them, 60 locations each
			time.Sleep(30 * time.Second)
			require.NoError(t, start(me, i, "all"))
		}
		time.Sleep(30 * time.Second)
		err = start(me, 66, "all") // 15 + 2940 used, 45 left
		assert.Equal(t, "limit_hour", code(err))
		assert.ErrorContains(t, err, "have 45 left; this check needs 60")
		assert.NoError(t, start(me, 67, "L01", "L02", "L03"), "a smaller check still fits")
		err = start(me, 68, "all")
		assert.Equal(t, "limit_hour", code(err))
		time.Sleep(err.(*Error).RetryAfter)
		assert.NoError(t, start(me, 69, "all"))
		time.Sleep(time.Minute)
	})
}

func TestIPv6ClientsShareTheirNetwork(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		site := newSite(t, &workers{}, listsOf(5), nil)
		for i := range runsPerClient + 1 {
			_, err := site.Start(netip.MustParseAddr(fmt.Sprintf("2a00:1:0:%x::1", i)), httpCheck(fmt.Sprintf("site%d.example", i), "L01"))
			if i < runsPerClient {
				require.NoError(t, err)
			} else {
				assert.Equal(t, "limit_minute", code(err))
			}
			time.Sleep(time.Second)
		}
		_, err := site.Start(netip.MustParseAddr("2a00:1:0:100::1"), httpCheck("last.example", "L01"))
		assert.NoError(t, err, "the next network is somebody else")
		time.Sleep(time.Second)
	})
}

func TestTargetLimitCountsEveryone(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		site := newSite(t, &workers{}, listsOf(5), nil)
		start := func(i int) error {
			_, err := site.Start(client(i), httpCheck(fmt.Sprintf("https://h%d.victim.example/?%d", i, i), "L01"))
			return err
		}
		for i := range runsPerTarget {
			require.NoError(t, start(i))
		}
		assert.Equal(t, "limit_target", code(start(runsPerTarget)))
		_, err := site.Start(client(runsPerTarget+1), Request{Type: "ping", Target: "victim.example", Locations: []string{"L01"}})
		assert.Equal(t, "limit_target", code(err), "another type of check is still the same target")
		time.Sleep(time.Minute)
		assert.NoError(t, start(runsPerTarget+2))
		time.Sleep(time.Second)
	})
}

// However many clients and targets there are, the workers are asked for testsPerSecond, and nobody
// is left waiting for long.
func TestOverallRate(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		w := &workers{}
		site := newSite(t, w, listsOf(60), nil)
		began, busy := time.Now(), 0
		for i := range 200 {
			_, err := site.Start(client(i), httpCheck(fmt.Sprintf("site%d.example", i), "all"))
			if err != nil {
				require.Equal(t, "busy", code(err))
				busy++
			}
		}
		assert.Equal(t, 194, busy) // each run takes 3 seconds to start, so six fit in the queue
		time.Sleep(time.Minute)
		sent := w.sent()
		require.Len(t, sent, 360)
		for i := range sent {
			if i+testsPerSecond < len(sent) {
				assert.GreaterOrEqual(t, sent[i+testsPerSecond].at.Sub(sent[i].at), time.Second)
			}
		}
		assert.LessOrEqual(t, sent[len(sent)-1].at.Sub(began), maxQueue+3*time.Second)
	})
}

func TestSameRequestIsReused(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		w := &workers{}
		site := newSite(t, w, listsOf(20), nil)
		first, err := site.Start(client(1), httpCheck("example.com", "L02", "L01"))
		require.NoError(t, err)
		for i := range 20 { // far past every limit
			again, err := site.Start(client(1), httpCheck("https://EXAMPLE.com:443", "l01", "L02", "L01"))
			require.NoError(t, err, i)
			assert.Same(t, first, again)
		}
		time.Sleep(reuseFor)
		other, err := site.Start(client(1), httpCheck("example.com", "L02", "L01"))
		require.NoError(t, err)
		assert.NotSame(t, first, other)
		time.Sleep(time.Second)
		assert.Len(t, w.sent(), 4)
	})
}

func TestLocationTrafficLimit(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		site := newSite(t, &workers{}, listsOf(20), nil)
		_, err := site.Start(client(1), httpCheck("example.com", "L01"))
		require.NoError(t, err)
		time.Sleep(time.Second)
		synctest.Wait()
		assert.EqualValues(t, 3<<20, site.limits.bytes["L01"], "a body cut at 2 MB is charged for what was in flight too")

		site.limits.bytes["L01"] = bytesPerLocation
		_, err = site.Start(client(2), httpCheck("two.example", "L01"))
		assert.Equal(t, "location_unavailable", code(err))
		run, err := site.Start(client(2), httpCheck("two.example", "all"))
		require.NoError(t, err)
		assert.Len(t, run.Locations, 19)
		time.Sleep(24 * time.Hour)
		_, err = site.Start(client(2), httpCheck("two.example", "L01"))
		assert.NoError(t, err)
		time.Sleep(time.Second)
	})
}

// What arrived counts however the transfer ended, and a broken body is still an answer.
func TestBrokenTransfersCount(t *testing.T) {
	for name, c := range map[string]struct {
		reply, status, says string
		bytes               int64
	}{
		"body broke off":    {`{"Public":true,"StatusCode":200,"BytesRead":1000,"BodyCut":"error"}`, statusOK, "but the body broke off", 1000 + inFlightWhenCut},
		"time ran out":      {`{"Public":true,"StatusCode":200,"BytesRead":1000,"BodyCut":"time"}`, statusOK, "200 over", 1000},
		"an older worker":   {`{"Public":true,"StatusCode":502,"FailureKind":"protocol","Info":"unexpected EOF"}`, statusFailed, "unexpected EOF", 0},
		"failed, with size": {`{"Public":true,"StatusCode":502,"FailureKind":"protocol","BytesRead":1000}`, statusFailed, "protocol", 1000},
	} {
		w := &workers{answer: func(context.Context, string, []byte) (string, error) { return c.reply, nil }}
		result, received, err := probe(t.Context(), w, httpCheck("https://a.example/"), Location{Code: "L01"}, nil)
		assert.NoError(t, err, name)
		assert.Equal(t, c.status, result.Status, name)
		assert.Contains(t, result.outcome(), c.says, name)
		assert.Equal(t, c.bytes, received, name)
	}
}

func TestStoredSizeCountsTheTarget(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		site := newSite(t, &workers{}, listsOf(5), nil)
		target := "https://a.example/" + strings.Repeat("a", 2000)
		_, err := site.Start(client(1), httpCheck(target, "L01"))
		require.NoError(t, err)
		time.Sleep(time.Second)
		synctest.Wait()
		assert.Greater(t, site.stored, int64(2*len(target)), "it is in the request and in the key")
		time.Sleep(keepFor)
		site.sweep(time.Now())
		assert.Zero(t, site.stored)
	})
}

func TestResultsAreDropped(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		site := newSite(t, &workers{}, listsOf(20), nil)
		run, err := site.Start(client(1), httpCheck("example.com"))
		require.NoError(t, err)
		time.Sleep(keepFor - time.Second)
		_, err = site.Find(run.ID)
		require.NoError(t, err)
		time.Sleep(time.Second)
		_, err = site.Find(run.ID)
		assert.Equal(t, "not_found", code(err))
		synctest.Wait()
		site.sweep(time.Now())
		assert.Empty(t, site.runs)
		assert.Empty(t, site.recent)
		assert.Empty(t, site.oldest)
		assert.Empty(t, site.limits.clients)
		assert.Empty(t, site.limits.targets)
		assert.Zero(t, site.stored)

		// Too much at once: the oldest goes first
		a, err := site.Start(client(1), httpCheck("a.example", "L01"))
		require.NoError(t, err)
		time.Sleep(time.Second)
		synctest.Wait()
		site.stored += maxStored
		b, err := site.Start(client(1), httpCheck("b.example", "L01"))
		require.NoError(t, err)
		time.Sleep(time.Second)
		_, err = site.Find(a.ID)
		assert.Error(t, err)
		_, err = site.Find(b.ID)
		assert.Error(t, err, "even the newest, as long as there is too much")
	})
}

func TestWorkerWithoutTheRulesIsNeverUsed(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		lapsed := false
		w := &workers{answer: func(_ context.Context, subject string, request []byte) (string, error) {
			switch {
			case subject == "PING-L01": // an older worker: it tries to ping "" and says nothing of Public
				return `{"WasSuccess":false,"FailureKind":"dns"}`, nil
			case subject == "PING-L02":
				return "", nats.ErrNoResponders
			case strings.HasSuffix(subject, "-L03") && lapsed:
				return `{"StatusCode":200}`, nil
			}
			return "", nil
		}}
		site := newSite(t, w, listsOf(6), nil)
		for _, l := range []string{"L01", "L02"} {
			_, err := site.Start(client(1), httpCheck("example.com", l))
			assert.Equal(t, "location_unavailable", code(err), l)
		}
		// One that is rolled back between two refreshes shows itself with its first answer
		lapsed = true
		run, err := site.Start(client(1), httpCheck("example.com", "all"))
		require.NoError(t, err)
		require.NoError(t, run.Wait(t.Context()))
		assert.Len(t, w.sent(), 4)
		for _, r := range site.view(run).Results {
			if r.Location == "L03" {
				assert.Equal(t, "offline", r.Error.Kind)
				assert.Nil(t, r.HTTP)
			} else {
				assert.Equal(t, statusOK, r.Status)
			}
		}
		_, err = site.Start(client(1), httpCheck("example.com", "L03"))
		assert.Equal(t, "location_unavailable", code(err))
	})
}

func TestEveryProbeIsMarkedAndCarriesTheBlockList(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		w := &workers{}
		site := newSite(t, w, listsOf(6), nil)
		for i, req := range []Request{httpCheck("a.example", "L00", "L01"), {Type: "ping", Target: "b.example", Locations: []string{"L00", "L01"}}, {Type: "dns", Target: "c.example", Locations: []string{"L00", "L01"}}} {
			_, err := site.Start(client(i), req)
			require.NoError(t, err)
			time.Sleep(time.Second)
		}
		sent := w.sent()
		require.Len(t, sent, 6)
		for _, a := range sent {
			assert.Contains(t, a.request, `"Public":true`)
			if !strings.HasPrefix(a.subject, "DNS") {
				assert.Contains(t, a.request, `"BlockedTargets":["198.41.0.0/24"]`)
				// L00 has no IPv6, so it is told to use IPv4; the other may choose
				assert.Contains(t, a.request, map[bool]string{true: `"NetType":1`, false: `"NetType":0`}[strings.HasSuffix(a.subject, "L00")])
			}
		}
	})
}

func TestFleet(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		l := listsOf(20)
		site := newSite(t, &workers{}, l, nil)
		usable := func(string) bool { return true }
		pick := func(ipVersion int, want ...string) (string, error) {
			got, _, err := site.Fleet.pick(want, ipVersion, usable)
			var codes []string
			for _, g := range got {
				codes = append(codes, g.Code)
			}
			return strings.Join(codes, " "), err
		}
		got, err := pick(0)
		require.NoError(t, err)
		assert.Len(t, strings.Fields(got), 20, "everywhere, unless asked for less")
		got, _ = pick(0, "spread")
		assert.Len(t, strings.Fields(got), spreadSize)
		assert.Contains(t, got, "L00")
		assert.Contains(t, got, "L19", "the far end belongs to a spread")
		again, _ := pick(0, "spread")
		assert.Equal(t, got, again)
		got, _ = pick(0, "NA", "l01", "NA")
		assert.Equal(t, "L00 L01 L07 L14", got)
		got, _ = pick(6, "NA")
		assert.Equal(t, "L07 L14", got, "a region leaves out places without IPv6")
		_, err = pick(6, "L00")
		assert.ErrorContains(t, err, "no IPv6")
		_, err = pick(0, "XXX")
		assert.Equal(t, "invalid_request", code(err))

		// Both services down: carry on with what was known
		l.locations, l.roster = "", ""
		site.Fleet.Refresh(t.Context())
		got, err = pick(6, "all")
		assert.NoError(t, err)
		assert.Len(t, strings.Fields(got), 16)
		// Disabled in the roster
		*l = *listsOf(20)
		l.roster = strings.Replace(l.roster, `"L01","Disabled":false`, `"L01","Disabled":true`, 1)
		site.Fleet.Refresh(t.Context())
		_, err = pick(0, "L01")
		assert.Equal(t, "location_unavailable", code(err))
	})
}

func TestOnlySomeLocations(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		site := newSite(t, &workers{}, listsOf(20), func(o *Options) { o.Only = []string{"L03", "L04"} })
		assert.Len(t, site.Fleet.Locations(), 2)
	})
}

func TestFailures(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		w := &workers{answer: func(ctx context.Context, subject string, request []byte) (string, error) {
			if strings.Contains(string(request), `"Hostname":""`) {
				return "", nil
			}
			switch subject {
			case "HTTP-L00":
				return `{"Public":true,"StatusCode":502,"FailureKind":"tls","Info":"certificate has expired"}`, nil
			case "HTTP-L01":
				<-ctx.Done()
				return "", ctx.Err()
			case "HTTP-L02":
				return "", nats.ErrNoResponders
			}
			return "", nil
		}}
		site := newSite(t, w, listsOf(4), nil)
		run, err := site.Start(client(1), httpCheck("example.com", "all"))
		require.NoError(t, err)
		require.NoError(t, run.Wait(t.Context()))
		v := site.view(run)
		assert.Equal(t, Summary{Locations: 4, OK: 1, Failed: 3, Fastest: 10, Median: 10, Slowest: 10}, v.Summary)
		assert.Equal(t, &Failure{"tls", "certificate has expired"}, v.Results[0].Error)
		assert.Equal(t, "offline", v.Results[1].Error.Kind)
		assert.Contains(t, v.Results[2].Error.Message, "not connected")
		assert.LessOrEqual(t, time.Since(run.Created), workerTimeout+time.Second)
	})
}

func TestBigRepliesAreCut(t *testing.T) {
	headers := map[string]string{}
	for i := range 200 {
		headers[fmt.Sprintf("x-%03d", i)] = strings.Repeat("é", 100)
	}
	got := httpResult(httpReply{Headers: headers})
	assert.True(t, got.HeadersCut)
	assert.LessOrEqual(t, Result{HTTP: got}.size(), int64(maxResultTextLength+maxHeadersKept*32+256))
	got = httpResult(httpReply{Headers: map[string]string{"a": strings.Repeat("é", 60_000), "b": "x"}})
	assert.True(t, got.HeadersCut)
	assert.LessOrEqual(t, len(got.Headers[0].Value), maxResultTextLength)
	assert.NotContains(t, got.Headers[0].Value, "\uFFFD")
}

// ---- Over HTTP

func call(site *Site, method, path, body string, headers ...string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.RemoteAddr = "127.0.0.1:1234"
	r.Header.Set("CF-Connecting-IP", "203.0.0.1")
	if method == http.MethodPost {
		r.Header.Set("Content-Type", "application/json")
	}
	for i := 0; i+1 < len(headers); i += 2 {
		r.Header.Set(headers[i], headers[i+1])
	}
	w := httptest.NewRecorder()
	site.Handler.ServeHTTP(w, r)
	return w
}

func TestAPI(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		site := newSite(t, &workers{}, listsOf(20), nil)
		w := call(site, "POST", "/v1/probes", `{"type":"http","target":"example.com","locations":["L01","L02"]}`)
		require.Equal(t, 200, w.Code, w.Body)
		var body struct{ Data RunView }
		require.NoError(t, json.Unmarshal(w.Body.Bytes(), &body))
		assert.True(t, body.Data.Complete)
		assert.Equal(t, "https://probe.test/r/"+body.Data.ID, body.Data.URL)
		assert.Equal(t, 10.0, body.Data.Results[0].Ms, "to the first byte: DNS, connect, TLS and wait, not the body")

		w = call(site, "GET", "/v1/probes/"+body.Data.ID, "")
		assert.Equal(t, 200, w.Code)
		assert.Contains(t, w.Header().Get("Cache-Control"), "public")
		w = call(site, "GET", "/v1/locations", "")
		assert.Equal(t, 20, strings.Count(w.Body.String(), `"code"`))

		for name, c := range map[string]struct {
			body, headers string
			status        int
			code          string
		}{
			"unknown field":   {`{"type":"http","target":"a.example","headers":{"x":"y"}}`, "application/json", 400, "invalid_request"},
			"two values":      {`{"type":"http","target":"a.example"}{}`, "application/json", 400, "invalid_request"},
			"not JSON":        {`type=http`, "application/json", 400, "invalid_request"},
			"form":            {`{"type":"http","target":"a.example"}`, "application/x-www-form-urlencoded", 415, "invalid_request"},
			"text/plain":      {`{"type":"http","target":"a.example"}`, "text/plain", 415, "invalid_request"},
			"no content type": {`{"type":"http","target":"a.example"}`, "", 415, "invalid_request"},
			"too large":       {`{"type":"` + strings.Repeat("a", maxRequestBody) + `"}`, "application/json", 413, "invalid_request"},
			"blocked domain":  {`{"type":"http","target":"www.ours.example"}`, "application/json", 403, "blocked"},
			"blocked address": {`{"type":"ping","target":"198.41.0.4"}`, "application/json", 403, "blocked"},
			"private address": {`{"type":"http","target":"http://10.0.0.1/"}`, "application/json", 400, "invalid_request"},
		} {
			w := call(site, "POST", "/v1/probes", c.body, "Content-Type", c.headers, "Origin", "https://evil.example")
			assert.Equal(t, c.status, w.Code, name)
			assert.Contains(t, w.Body.String(), `"code":"`+c.code+`"`, name)
			assert.Empty(t, w.Header().Get("Access-Control-Allow-Origin"), name)
		}
		assert.Equal(t, 404, call(site, "GET", "/v1/probes/nope", "").Code)
		assert.Equal(t, 404, call(site, "GET", "/nope", "").Code)
		for name := range call(site, "OPTIONS", "/v1/probes", "", "Origin", "https://evil.example", "Access-Control-Request-Method", "POST").Header() {
			assert.NotContains(t, name, "Access-Control", "a preflight gets no permission")
		}

		for i := range runsPerClient - 1 { // one was spent above
			require.Equal(t, 200, call(site, "POST", "/v1/probes", fmt.Sprintf(`{"type":"ping","target":"s%d.example"}`, i)).Code)
		}
		w = call(site, "POST", "/v1/probes", `{"type":"ping","target":"last.example"}`)
		assert.Equal(t, 429, w.Code)
		assert.NotEmpty(t, w.Header().Get("Retry-After"))
	})
}

func TestStream(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		site := newSite(t, &workers{}, listsOf(20), nil)
		w := call(site, "POST", "/v1/probes", `{"type":"dns","target":"example.com","locations":["L01","L02","L03"]}`, "Accept", typeNDJSON)
		assert.Equal(t, typeNDJSON, w.Header().Get("Content-Type"))
		var kinds []string
		var last struct{ Run *RunView }
		for scanner := bufio.NewScanner(w.Body); scanner.Scan(); {
			var line map[string]json.RawMessage
			require.NoError(t, json.Unmarshal(scanner.Bytes(), &line))
			for kind := range line {
				kinds = append(kinds, kind)
			}
			require.NoError(t, json.Unmarshal(scanner.Bytes(), &last))
		}
		assert.Equal(t, []string{"run", "result", "result", "result", "run"}, kinds)
		assert.True(t, last.Run.Complete)
		assert.Equal(t, "NOERROR", last.Run.Results[2].DNS.Code)
	})
}

func TestTurnedOff(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		w := &workers{}
		site := newSite(t, w, listsOf(5), func(o *Options) { o.Off = true })
		assert.Equal(t, 503, call(site, "POST", "/v1/probes", `{"type":"http","target":"example.com"}`).Code)
		assert.Contains(t, call(site, "POST", "/graphql", `{"query":"mutation{http(url:\"example.com\"){id}}"}`).Body.String(), "disabled")
		assert.Equal(t, 200, call(site, "GET", "/", "").Code)
		assert.Empty(t, w.sent())
	})
}

func TestClientAddress(t *testing.T) {
	for _, c := range []struct{ name, remote, cf, want string }{
		{"through the tunnel", "127.0.0.1:1", "203.0.113.9", "203.0.113.9"},
		{"over IPv6", "[::1]:1", "2a00:1::1", "2a00:1::1"},
		{"an IPv4 address written as IPv6", "127.0.0.1:1", "::ffff:203.0.113.9", "203.0.113.9"},
		{"not from this host: the header does not count", "198.51.100.7:1", "1.2.3.4", "198.51.100.7"},
		{"no header", "127.0.0.1:1", "", "127.0.0.1"},
		{"nonsense", "127.0.0.1:1", "y", "127.0.0.1"},
	} {
		r := httptest.NewRequest("GET", "/", nil)
		r.RemoteAddr = c.remote
		r.Header.Set("CF-Connecting-IP", c.cf)
		// a visitor can send these through Cloudflare
		r.Header.Set("X-Real-IP", "192.0.2.77")
		r.Header.Set("X-Forwarded-For", "192.0.2.77")
		assert.Equal(t, c.want, clientAddress(r).String(), c.name)
	}
}

func TestGraphQL(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		w := &workers{}
		site := newSite(t, w, listsOf(20), nil)
		ask := func(query string) string {
			body, _ := json.Marshal(map[string]any{"query": query})
			return call(site, "POST", "/graphql", string(body)).Body.String()
		}
		got := ask(`mutation { a: http(url: "a.example", locations: ["L01"]) { id complete results { location ms http { statusCode timings { tls } headers { name value } } error { kind } } }
			b: dns(name: "b.example", record: "A", locations: ["L01"]) { results { dns { code answers { value } } } } }`)
		assert.NotContains(t, got, `"errors"`)
		assert.Contains(t, got, `"statusCode":200`)
		assert.Contains(t, got, `"value":"192.0.2.1"`)
		assert.Len(t, w.sent(), 2)

		// The same limits, spent by each field
		for i := range (runsPerClient - 2) / 2 {
			got = ask(fmt.Sprintf(`mutation { a: ping(host: "c%d.example") { id } b: ping(host: "d%d.example") { id } }`, i, i))
			require.NotContains(t, got, `"errors"`)
		}
		got = ask(`mutation { a: ping(host: "e.example") { id } b: ping(host: "f.example") { id } }`)
		assert.Contains(t, got, `"code":"limit_minute"`)
		assert.Contains(t, got, `"retryAfter"`)

		assert.Contains(t, ask(`mutation { ping(host: "10.0.0.1") { id } }`), "not a public address")
		assert.Contains(t, ask(`{ locations { code available } }`), `"L19"`)
		assert.Contains(t, ask(`{ run(id: "x") { id } }`), `"not_found"`)
		assert.Equal(t, 405, call(site, "GET", "/graphql?query={locations{code}}", "").Code)
		assert.Equal(t, 415, call(site, "POST", "/graphql", `{"query":"{locations{code}}"}`, "Content-Type", "text/plain").Code)
		assert.Equal(t, 400, call(site, "POST", "/graphql", `[{"query":"{locations{code}}"}]`).Code)

		introspection, err := os.ReadFile("testdata/introspection.graphql")
		require.NoError(t, err)
		got = ask(string(introspection))
		assert.NotContains(t, got, `"errors"`)
		assert.Contains(t, got, `"HttpResult"`)
	})
}

func TestGraphQLQueriesAtOnce(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		w := &workers{answer: func(context.Context, string, []byte) (string, error) { time.Sleep(5 * time.Second); return "", nil }}
		site := newSite(t, w, listsOf(5), nil)
		ask := func(body string, from int) *httptest.ResponseRecorder {
			return call(site, "POST", "/graphql", body, "CF-Connecting-IP", client(from).String())
		}
		const query = `{"query":"{ locations { code } }"}`

		// Mutations that wait for their results don't hold up queries
		var waiting sync.WaitGroup
		for i := range 2 * maxGraphQLQueries {
			waiting.Go(func() {
				got := ask(fmt.Sprintf(`{"query":"mutation { ping(host: \"h%d.example\", locations: [\"L01\"]) { complete } }"}`, i), i)
				assert.Contains(t, got.Body.String(), `"complete":true`)
			})
		}
		time.Sleep(time.Second)
		began := time.Now()
		for range 2 * maxGraphQLQueries { // each gives its place back
			assert.Equal(t, 200, ask(query, 50).Code)
		}
		assert.Zero(t, time.Since(began))
		waiting.Wait()

		for range maxGraphQLQueries {
			site.queries <- struct{}{}
		}
		for name, body := range map[string]string{
			"query":    query,
			"mutation": `{"query":"mutation { ping(host: \"x.example\") { id } }"}`,
			"wrong":    `{"query":"mutation { x y z }"}`,
		} {
			got := ask(body, 50)
			assert.Equal(t, 503, got.Code, name)
			assert.Contains(t, got.Body.String(), `"code":"busy"`, name)
		}
		go func() { time.Sleep(graphQLQueryWait / 2); <-site.queries }()
		assert.Equal(t, 200, ask(query, 50).Code, "a short wait is enough when a place comes free")
	})
}

func TestCheckDocument(t *testing.T) {
	for name, c := range map[string]struct{ query, fail string }{
		"fine":                 {`query { locations { code } run(id: "x") { results { http { headers { name } } } } }`, ""},
		"three roots":          {`mutation { a: ping(host: "a") { id } b: ping(host: "b") { id } c: ping(host: "c") { id } }`, "top-level"},
		"roots in a fragment":  {`mutation { ...f } fragment f on Mutation { a: ping(host: "a") { id } b: ping(host: "b") { id } c: ping(host: "c") { id } }`, "top-level"},
		"roots inline":         {`mutation { ... on Mutation { a: ping(host: "a") { id } b: ping(host: "b") { id } } c: ping(host: "c") { id } }`, "top-level"},
		"aliases lower down":   {`{ run(id: "x") { results { a: http { headers { name } } b: http { headers { name } } } } }`, "alias"},
		"aliases in fragment":  {`{ run(id: "x") { ...f } } fragment f on Run { a: results { ms } }`, "alias"},
		"circular fields":      {`{ __schema { types { fields { type { fields { name } } } } } }`, "inside itself"},
		"circular fragment":    {`{ ...f } fragment f on Query { ...f }`, "too large"},
		"circular with fields": {`{ run(id: "x") { ...f } } fragment f on Run { results { location } ...f }`, "too large"},
		"doubling fragments":   {`{ run(id: "x") { ...a } } fragment a on Query{...b ...b} fragment b on Query{...c ...c} fragment c on Query{...d ...d} fragment d on Query{...e ...e} fragment e on Query{...f ...f} fragment f on Query{...g ...g} fragment g on Query{...h ...h} fragment h on Query{...i ...i} fragment i on Query{x x}`, "too large"},
		"too deep":             {`{ __type(name: "x") { ofType { ofType { ofType { ofType { ofType { ofType { ofType { ofType { ofType { ofType { ofType { ofType { ofType { ofType { name } } } } } } } } } } } } } } } }`, "deep"},
		"not a query":          {`{`, "parsed"},
		"unused circle":        {`{ locations { code } } fragment f on Query { ...f }`, "too large"},
		"two of one name":      {`{ ...f } fragment f on Query { ...f } fragment f on Query { locations { code } }`, "twice"},
		"missing fragment":     {`{ ...f }`, "missing"},
		"many fragments":       {`{ locations { code } }` + strings.Repeat(` fragment f on Run { id }`, 10), "operations and fragments"},
		"type definitions":     {`type A { a: Int }`, "only operations"},
		"many variables":       {`query(` + strings.Repeat("$a:Int ", 400) + `) { locations { code } }`, "too many variables"},
		"nested default":       {`query($a: Int = [[1]]) { locations { code } }`, "single values"},
		"nested list":          {`mutation { ping(host: "a", locations: ` + strings.Repeat("[", 300) + strings.Repeat("]", 300) + `) { id } }`, "single values"},
		"object":               {`mutation { ping(host: {a: 1}) { id } }`, "object"},
		"long list":            {`mutation { ping(host: "a", locations: [` + strings.Repeat(`"a",`, 400) + `]) { id } }`, "too many variables"},
		"repeated arguments":   {`mutation { ping(host: "a") { ` + strings.Repeat("id(a: 1) ", 100) + `} }`, "arguments"},
		"arguments in unused":  {`{ locations { code } } fragment f on Run { ` + strings.Repeat("id(a: 1) ", 100) + `}`, "arguments"},
		"directives":           {`{ locations { code @a } }`, "directives"},
		"many lines":           {strings.Repeat("\n", 300) + `{ locations { code } }`, "lines"},
		"empty":                {``, ""}, // the library says what is missing
	} {
		_, err := checkDocument(c.query)
		if c.fail == "" {
			assert.NoError(t, err, name)
		} else {
			assert.ErrorContains(t, err, c.fail, name)
		}
	}
}

func TestPages(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		site := newSite(t, &workers{}, listsOf(5), nil)
		loads := regexp.MustCompile(`(?:src|<link rel="(?:icon|stylesheet)"[^>]*href)="([^"]*)"`)
		for _, path := range []string{"/", "/r/abc", "/about", "/api"} {
			w := call(site, "GET", path, "")
			require.Equal(t, 200, w.Code, path)
			body := w.Body.String()
			assert.Contains(t, w.Header().Get("Content-Security-Policy"), "script-src 'self' https://api.tobrien.me;")
			assert.Contains(t, w.Header().Get("Content-Security-Policy"), "connect-src 'self' https://api.tobrien.me;")
			assert.Equal(t, 1, strings.Count(body, `data-before-send="probeStatistics"`), "the statistics may not get what was checked")
			assert.Regexp(t, `statistics\.js" defer></script>\s*<script defer src="https://api\.tobrien\.me/`, body, "with async it could start before its filter is there")
			assert.NotRegexp(t, `<script>|<style>| style="| on[a-z]+="`, body, "the policy would block it")
			for _, m := range loads.FindAllStringSubmatch(body, -1) {
				if strings.HasPrefix(m[1], "https://api.tobrien.me/") {
					continue // the statistics, which the policy allows
				}
				assert.True(t, strings.HasPrefix(m[1], "/assets/"), "%s loads %s", path, m[1])
				assert.NotContains(t, m[1], "?", "the zone's cache ignores the query")
				asset := call(site, "GET", m[1], "")
				assert.Equal(t, 200, asset.Code, m[1])
				assert.Contains(t, asset.Header().Get("Cache-Control"), "immutable", m[1])
			}
		}
		old := call(site, "GET", "/assets/0123456789ab/land.svg", "") // the style sheet draws the map with it
		assert.Equal(t, 200, old.Code)
		assert.Equal(t, "no-store", old.Header().Get("Cache-Control"), "not what that version had")
		assert.Equal(t, 404, call(site, "GET", "/assets/0123456789ab/index.html", "").Code)
		assert.Equal(t, "noindex", call(site, "GET", "/r/abc", "").Header().Get("X-Robots-Tag"))
		about := call(site, "GET", "/about", "").Body.String()
		assert.Contains(t, about, "3000 an hour")
		assert.Contains(t, about, `href="https://contact.test/"`)
	})
	for _, name := range []string{"web/style.css", "web/app.js"} {
		body, err := webFiles.ReadFile(name)
		require.NoError(t, err)
		own := strings.ReplaceAll(string(body), "url(land.svg)", "")
		assert.NotRegexp(t, `@import|url\(|innerHTML|insertAdjacentHTML`, own, name)
	}
}

// The about page tells site owners what to block, so it must be what the workers send.
func TestUserAgentMatchesTheWorker(t *testing.T) {
	source, err := os.ReadFile("../../../Action-Delay-API-Worker/services/public.go")
	if err != nil {
		t.Skip("the worker's source is not here")
	}
	assert.Contains(t, string(source), `"`+WorkerUserAgent+`"`)
}
