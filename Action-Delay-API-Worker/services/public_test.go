package services

import (
	"compress/gzip"
	"context"
	"crypto/x509"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"action-delay-api-worker/config"
	"action-delay-api-worker/models"

	"github.com/miekg/dns"
)

// publicTestServer serves h over HTTP and lets public probes reach it: its port is allowed and
// this host's addresses do not count as its own.
func publicTestServer(t *testing.T, h http.HandlerFunc) *httptest.Server {
	t.Helper()
	ts := httptest.NewServer(h)
	t.Cleanup(ts.Close)
	allowPublicPort(t, ts.URL)
	return ts
}

func allowPublicPort(t *testing.T, rawURL string) {
	t.Helper()
	u, err := url.Parse(rawURL)
	if err != nil {
		t.Fatal(err)
	}
	oldPorts, oldOwn := publicPorts, ownAddresses
	publicPorts = map[string]bool{u.Port(): true}
	ownAddresses = func() map[netip.Addr]bool { return nil }
	t.Cleanup(func() { publicPorts, ownAddresses = oldPorts, oldOwn })
}

func publicGet(t *testing.T, req *models.HTTPRequest) *models.HTTPResponse {
	t.Helper()
	req.Public = true
	resp := newParityHTTPService().PerformRequestWithTiming(context.Background(), req)
	if !resp.Public {
		t.Errorf("reply for %s does not say Public", req.URL)
	}
	return resp
}

func publicTestRoots(t *testing.T, ts *httptest.Server) {
	t.Helper()
	old := publicRoots
	publicRoots = x509.NewCertPool()
	publicRoots.AddCert(ts.Certificate())
	t.Cleanup(func() { publicRoots = old })
}

func TestPublicHTTPRefusesRequests(t *testing.T) {
	post := models.MethodPOST
	for name, req := range map[string]*models.HTTPRequest{
		"loopback":           {URL: "http://127.0.0.1/"},
		"private":            {URL: "http://10.0.0.1/"},
		"tailnet":            {URL: "http://100.100.100.100/"},
		"metadata":           {URL: "http://169.254.169.254/latest/meta-data"},
		"IPv6 loopback":      {URL: "http://[::1]/"},
		"mapped loopback":    {URL: "http://[::ffff:127.0.0.1]/"},
		"full-width dots":    {URL: "http://127。0。0。1/"},
		"other port":         {URL: "http://1.1.1.1:8080/"},
		"ssh port":           {URL: "http://1.1.1.1:22/"},
		"ftp":                {URL: "ftp://1.1.1.1/"},
		"file":               {URL: "file:///etc/passwd"},
		"no scheme":          {URL: "1.1.1.1"},
		"no host":            {URL: "http:///x"},
		"credentials":        {URL: "http://user:pass@1.1.1.1/"},
		"POST":               {URL: "http://1.1.1.1/", Method: &post},
		"blocked address":    {URL: "http://192.0.2.7/", BlockedTargets: []string{"192.0.2.0/24"}},
		"blocked IPv6":       {URL: "http://[2001:db8::7]/", BlockedTargets: []string{"2001:db8::/32"}},
		"blocked via NAT64":  {URL: "http://[64:ff9b::c000:207]/", BlockedTargets: []string{"192.0.2.0/24"}},
		"broken block list":  {URL: "http://192.0.2.7/", BlockedTargets: []string{"nonsense"}},
		"override is no way": {URL: "http://127.0.0.1/", DNSResolveOverride: "1.1.1.1"},
	} {
		t.Run(name, func(t *testing.T) {
			withAllowedTargets(t) // no exceptions, like a real host
			start := time.Now()
			resp := publicGet(t, req)
			if resp.FailureKind != models.FailureRefused {
				t.Errorf("FailureKind=%q info=%q, want refused", resp.FailureKind, resp.Info)
			}
			if d := time.Since(start); d > 2*time.Second {
				t.Errorf("took %v; a refusal must not touch the network", d)
			}
		})
	}
}

func TestPublicHTTPRefusesOwnAddress(t *testing.T) {
	// Loopback stands in for the host's public address: allowed by the config, but its own.
	var hits atomic.Int32
	ts := publicTestServer(t, func(http.ResponseWriter, *http.Request) { hits.Add(1) })
	ownAddresses = func() map[netip.Addr]bool {
		return map[netip.Addr]bool{netip.MustParseAddr("127.0.0.1"): true}
	}
	if resp := publicGet(t, &models.HTTPRequest{URL: ts.URL}); resp.FailureKind != models.FailureRefused || hits.Load() != 0 {
		t.Errorf("FailureKind=%q hits=%d, want refused and 0", resp.FailureKind, hits.Load())
	}
}

func TestOwnAddressesHoldsLoopback(t *testing.T) {
	if own := ownAddresses(); !own[netip.MustParseAddr("127.0.0.1")] {
		t.Errorf("127.0.0.1 missing from %v", own)
	}
}

func TestPublicHTTPStopsAtBodyCap(t *testing.T) {
	var sent atomic.Int64
	endless := func(w http.ResponseWriter, r *http.Request) {
		chunk := make([]byte, 32<<10)
		for {
			n, err := w.Write(chunk)
			sent.Add(int64(n))
			if err != nil {
				return
			}
		}
	}
	cases := map[string]struct {
		h       http.HandlerFunc
		bytes   int64
		bodyCut string
	}{
		"endless": {endless, publicMaxBody, "size"},
		"content length lies high": {func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Length", "99999999999")
			endless(w, r)
		}, publicMaxBody, "size"},
		"one byte over": {func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write(make([]byte, publicMaxBody+1)) }, publicMaxBody, "size"},
		"exactly at":    {func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write(make([]byte, publicMaxBody)) }, publicMaxBody, ""},
		"small":         {func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte("hello")) }, 5, ""},
		"breaks off": {func(w http.ResponseWriter, r *http.Request) {
			_, _ = w.Write(make([]byte, 100<<10))
			w.(http.Flusher).Flush()
			panic(http.ErrAbortHandler)
		}, 100 << 10, "error"},
		"ends before its length": {func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Length", "1000")
			_, _ = w.Write([]byte("partial"))
			w.(http.Flusher).Flush()
		}, 7, "error"},
		"error status": {func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(500); endless(w, r) }, publicMaxBody, "size"},
		"gzip bomb is not expanded": {func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Encoding", "gzip")
			zw := gzip.NewWriter(w)
			_, _ = io.CopyN(zw, zeros{}, 200<<20)
			_ = zw.Close()
		}, -1, ""},
	}
	for name, c := range cases {
		for _, h2 := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s/h2=%v", name, h2), func(t *testing.T) {
				sent.Store(0)
				resp := h2Get(t, c.h, h2)
				if resp.StatusCode == 0 || resp.FailureKind != "" {
					t.Fatalf("StatusCode=%d FailureKind=%q Info=%q", resp.StatusCode, resp.FailureKind, resp.Info)
				}
				if resp.BodyCut != c.bodyCut || (c.bytes >= 0 && resp.BytesRead != c.bytes) {
					t.Errorf("BytesRead=%d BodyCut=%q, want %d %q", resp.BytesRead, resp.BodyCut, c.bytes, c.bodyCut)
				}
				if c.bytes < 0 && resp.BytesRead > 1<<20 {
					t.Errorf("BytesRead=%d: the compressed body was expanded", resp.BytesRead)
				}
				if resp.Body != "" {
					t.Error("the body came back")
				}
				time.Sleep(50 * time.Millisecond)
				if n := sent.Load(); n > 16<<20 {
					t.Errorf("the server got %d bytes out; the connection stayed open", n)
				}
			})
		}
	}
}

type zeros struct{}

func (zeros) Read(p []byte) (int, error) { clear(p); return len(p), nil }

// h2Get probes h over HTTP/1.1, or over HTTP/2 with a certificate the probe trusts.
func h2Get(t *testing.T, h http.HandlerFunc, h2 bool) *models.HTTPResponse {
	t.Helper()
	if !h2 {
		return publicGet(t, &models.HTTPRequest{URL: publicTestServer(t, h).URL})
	}
	ts := httptest.NewUnstartedServer(h)
	ts.EnableHTTP2 = true
	ts.StartTLS()
	t.Cleanup(ts.Close)
	allowPublicPort(t, ts.URL)
	publicTestRoots(t, ts)
	resp := publicGet(t, &models.HTTPRequest{URL: ts.URL})
	if resp.FailureKind == "" && resp.Protocol != "HTTP/2.0" {
		t.Errorf("Protocol=%q, want HTTP/2.0 (info %q)", resp.Protocol, resp.Info)
	}
	return resp
}

func TestPublicHTTPSlowBodyKeepsTheAnswer(t *testing.T) {
	ts := publicTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Kind", "stream")
		for r.Context().Err() == nil {
			_, _ = w.Write([]byte("."))
			w.(http.Flusher).Flush()
			time.Sleep(20 * time.Millisecond)
		}
	})
	timeout := 400
	start := time.Now()
	resp := publicGet(t, &models.HTTPRequest{URL: ts.URL, TimeoutMs: &timeout})
	if resp.StatusCode != 200 || resp.BodyCut != "time" || resp.BytesRead == 0 || resp.Headers["x-kind"] != "stream" {
		t.Errorf("got status %d, cut %q, %d bytes, headers %v", resp.StatusCode, resp.BodyCut, resp.BytesRead, resp.Headers)
	}
	if d := time.Since(start); d > 2*time.Second {
		t.Errorf("took %v", d)
	}
}

func TestPublicTimeoutCannotBeRaised(t *testing.T) {
	long := 120_000
	if got := *publicTimeout(&long); got != publicTimeoutMs {
		t.Errorf("publicTimeout(120000) = %d", got)
	}
	if got := *publicTimeout(nil); got != publicTimeoutMs {
		t.Errorf("publicTimeout(nil) = %d", got)
	}
}

func TestPublicHTTPHeaderCap(t *testing.T) {
	for _, h2 := range []bool{false, true} {
		t.Run(fmt.Sprintf("h2=%v", h2), func(t *testing.T) {
			resp := h2Get(t, func(w http.ResponseWriter, r *http.Request) {
				for i := range 100 {
					w.Header().Set(fmt.Sprintf("X-Big-%d", i), strings.Repeat("a", 2000))
				}
			}, h2)
			if resp.FailureKind == "" {
				t.Errorf("200 KB of headers accepted: status %d, %d headers", resp.StatusCode, len(resp.Headers))
			}
		})
	}
}

func TestPublicHTTPSendsOnlyTheFixedRequest(t *testing.T) {
	var got *http.Request
	var body []byte
	var hits atomic.Int32
	ts := publicTestServer(t, func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		got = r.Clone(context.Background())
		body, _ = io.ReadAll(r.Body)
		http.Redirect(w, r, "http://127.0.0.1:1/", http.StatusFound)
	})
	retries, reuse, random := 6, true, 1000
	resp := publicGet(t, &models.HTTPRequest{
		URL: ts.URL + "/path?q=1", Headers: map[string]string{"Authorization": "x", "Host": "evil.test", "User-Agent": "curl"},
		Body: []byte("hello"), RandomBytesBody: &random, RetriesCount: &retries, EnableConnectionReuse: &reuse,
		CustomDNSServerOverride: "100.100.100.100",
	})
	if resp.StatusCode != http.StatusFound || resp.Headers["Location"] != "http://127.0.0.1:1/" {
		t.Errorf("redirect was not reported as it came: %d %v", resp.StatusCode, resp.Headers)
	}
	if hits.Load() != 1 || got.Header.Get("Authorization") != "" || got.Host == "evil.test" || len(body) != 0 {
		t.Errorf("hits=%d host=%q headers=%v body=%d bytes", hits.Load(), got.Host, got.Header, len(body))
	}
	if ua := got.Header.Get("User-Agent"); ua != publicUserAgent {
		t.Errorf("User-Agent=%q", ua)
	}
	if resp.RemoteIP != "127.0.0.1" || resp.Timings == nil || resp.Timings.ConnectMs <= 0 || resp.Protocol != "HTTP/1.1" {
		t.Errorf("RemoteIP=%q Timings=%+v Protocol=%q", resp.RemoteIP, resp.Timings, resp.Protocol)
	}
}

func TestPublicHTTPDoesNotRetry(t *testing.T) {
	var hits atomic.Int32
	ts := publicTestServer(t, func(w http.ResponseWriter, r *http.Request) { hits.Add(1); w.WriteHeader(503) })
	if resp := publicGet(t, &models.HTTPRequest{URL: ts.URL}); resp.StatusCode != 503 || hits.Load() != 1 {
		t.Errorf("status=%d hits=%d, want 503 once", resp.StatusCode, hits.Load())
	}
}

func TestPublicHTTPHandshakeThatNeverEnds(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	closed := make(chan struct{})
	go func() {
		c, err := ln.Accept()
		if err != nil {
			return
		}
		_, _ = io.Copy(io.Discard, c) // take the ClientHello, say nothing, wait for the close
		close(closed)
	}()
	target := "https://" + ln.Addr().String()
	allowPublicPort(t, target)
	timeout := 300
	resp := publicGet(t, &models.HTTPRequest{URL: target, TimeoutMs: &timeout})
	if resp.FailureKind != models.FailureTimeout {
		t.Errorf("FailureKind=%q", resp.FailureKind)
	}
	select {
	case <-closed:
	case <-time.After(publicTimeoutMs*time.Millisecond + 2*time.Second):
		t.Error("the connection outlived the probe")
	}
}

func TestPublicConcurrencyIsCapped(t *testing.T) {
	release := make(chan struct{})
	var running atomic.Int32
	ts := publicTestServer(t, func(w http.ResponseWriter, r *http.Request) { running.Add(1); <-release })
	svc := newParityHTTPService()
	done := make(chan *models.HTTPResponse, publicMaxConcurrency)
	for range publicMaxConcurrency {
		go func() {
			done <- svc.PerformRequestWithTiming(context.Background(), &models.HTTPRequest{URL: ts.URL, Public: true})
		}()
	}
	for deadline := time.Now().Add(5 * time.Second); running.Load() < publicMaxConcurrency; time.Sleep(5 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatalf("only %d probes started", running.Load())
		}
	}
	if resp := publicGet(t, &models.HTTPRequest{URL: ts.URL}); resp.FailureKind != models.FailureBusy {
		t.Errorf("FailureKind=%q, want busy", resp.FailureKind)
	}
	// Measurements are not held up by them
	if resp := svc.PerformRequestWithTiming(context.Background(), &models.HTTPRequest{URL: "http://127.0.0.1:1/", RetriesCount: new(int)}); resp.FailureKind != models.FailureConnect {
		t.Errorf("a normal probe got %q", resp.FailureKind)
	}
	close(release)
	for range publicMaxConcurrency {
		<-done
	}
	if resp := publicGet(t, &models.HTTPRequest{URL: ts.URL}); resp.StatusCode != 200 {
		t.Errorf("slots were not given back: %q", resp.FailureKind)
	}
}

func TestPublicTargets(t *testing.T) {
	var many []net.IP
	for i := range 100 {
		many = append(many, net.IPv4(1, 2, 3, byte(i)), net.ParseIP(fmt.Sprintf("2606:4700::%d", i)))
	}
	got, err := publicTargets(many, nil)
	if err != nil || len(got) != 2 || got[0].To4() != nil || got[1].To4() == nil {
		t.Errorf("got %v, %v; want one IPv6 then one IPv4", got, err)
	}
	// A blocked address is skipped, and refused only when nothing else is left
	mixed := []net.IP{net.IPv4(192, 0, 2, 1), net.IPv4(1, 1, 1, 1)}
	if got, err := publicTargets(mixed, []string{"192.0.2.0/24"}); err != nil || len(got) != 1 || !got[0].Equal(mixed[1]) {
		t.Errorf("got %v, %v", got, err)
	}
	if _, err := publicTargets(mixed[:1], []string{"192.0.2.0/24"}); err == nil {
		t.Error("a blocked address was allowed")
	}
}

func publicDNSTestServer(t *testing.T, h dns.HandlerFunc) {
	t.Helper()
	pc, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	serveDNS(t, &dns.Server{PacketConn: pc, Handler: h})
	addr := pc.LocalAddr().String()
	_, port, _ := net.SplitHostPort(addr)
	oldPort, oldServers, oldV4, oldV6 := dnsServerPort, publicDNSServers, defaultDNSServersV4, defaultDNSServersV6
	dnsServerPort, publicDNSServers = port, map[string]bool{"127.0.0.1": true}
	defaultDNSServersV4, defaultDNSServersV6 = []string{addr}, []string{addr}
	t.Cleanup(func() {
		dnsServerPort, publicDNSServers, defaultDNSServersV4, defaultDNSServersV6 = oldPort, oldServers, oldV4, oldV6
	})
}

func TestPublicNamePointingAtPrivateAddress(t *testing.T) {
	var hits atomic.Int32
	ts := publicTestServer(t, func(http.ResponseWriter, *http.Request) { hits.Add(1) })
	_, port, _ := net.SplitHostPort(strings.TrimPrefix(ts.URL, "http://"))
	publicDNSTestServer(t, func(w dns.ResponseWriter, r *dns.Msg) { replyA(w, r, "10.1.2.3") })
	resp := publicGet(t, &models.HTTPRequest{URL: "http://rebind.test:" + port + "/"})
	if resp.FailureKind != models.FailureDNS {
		t.Errorf("FailureKind=%q info=%q, want dns", resp.FailureKind, resp.Info)
	}
	ping := NewPingService(&config.Config{DisableLogsForErrors: true}, slog.New(slog.DiscardHandler)).
		PerformPing(context.Background(), &models.PingRequest{Hostname: "rebind.test", Public: true})
	if ping.WasSuccess || !ping.Public || ping.FailureKind != models.FailureDNS {
		t.Errorf("ping: %+v", ping)
	}
}

func TestPublicDNS(t *testing.T) {
	var queries atomic.Int32
	publicDNSTestServer(t, func(w dns.ResponseWriter, r *dns.Msg) {
		queries.Add(1)
		m := new(dns.Msg)
		m.SetReply(r)
		if r.Question[0].Name == "missing.test." {
			m.Rcode = dns.RcodeNameError
		} else {
			rr, _ := dns.NewRR("example.test. 60 IN MX 10 mail.example.test.")
			m.Answer = append(m.Answer, rr)
		}
		_ = w.WriteMsg(m)
	})
	svc := NewDNSService(&config.Config{DisableLogsForErrors: true}, slog.New(slog.DiscardHandler))
	look := func(name, typ, server string) *models.DNSResponse {
		resp := svc.PerformLookup(context.Background(), &models.DNSRequest{QueryName: name, QueryType: typ, DnsServer: server, Public: true})
		if !resp.Public {
			t.Errorf("%s %s: reply does not say Public", name, typ)
		}
		return resp
	}
	if resp := look("example.test", "mx", "127.0.0.1"); len(resp.Answers) != 1 || resp.Answers[0].Value != "10 mail.example.test." {
		t.Errorf("answers %+v", resp.Answers)
	}
	queries.Store(0)
	if resp := look("missing.test", "A", "127.0.0.1"); resp.ResponseCode != "NotExistentDomain" || queries.Load() != 1 {
		t.Errorf("NXDOMAIN gave %q after %d queries, want 1", resp.ResponseCode, queries.Load())
	}
	queries.Store(0)
	for _, c := range [][3]string{
		{"example.test", "ANY", "127.0.0.1"}, {"example.test", "AXFR", "127.0.0.1"}, {"example.test", "", "127.0.0.1"},
		{"example.test", "A", "8.8.4.4"}, {"example.test", "A", "ns.evil.test"}, {"", "A", "127.0.0.1"},
	} {
		if resp := look(c[0], c[1], c[2]); resp.FailureKind != models.FailureRefused {
			t.Errorf("%v: FailureKind=%q, want refused", c, resp.FailureKind)
		}
	}
	if queries.Load() != 0 {
		t.Errorf("refused lookups sent %d queries", queries.Load())
	}
}

func TestPublicPingRefusals(t *testing.T) {
	withAllowedTargets(t)
	svc := NewPingService(&config.Config{DisableLogsForErrors: true}, slog.New(slog.DiscardHandler))
	for _, req := range []*models.PingRequest{
		{Hostname: "127.0.0.1"}, {Hostname: "100.100.100.100"}, {Hostname: ""},
		{Hostname: "192.0.2.1", BlockedTargets: []string{"192.0.2.0/24"}},
	} {
		req.Public = true
		if resp := svc.PerformPing(context.Background(), req); !resp.Public || resp.FailureKind != models.FailureRefused {
			t.Errorf("%q: %+v, want refused", req.Hostname, resp)
		}
	}
}

func TestPublicPingResponse(t *testing.T) {
	ip := net.IPv4(1, 1, 1, 1)
	r := publicPingResponse(ip, []float64{3, 1, 2}, 4, "TimedOut", "")
	if !r.WasSuccess || r.Sent != 4 || r.Received != 3 || r.ResponseTimeMsMin != 1 || r.ResponseTimeMsMax != 3 || r.ResponseTimeMsAvg != 2 {
		t.Errorf("%+v", r)
	}
	if r := publicPingResponse(ip, nil, 4, "TimedOut", ""); r.WasSuccess || r.FailureKind != models.FailureTimeout || r.Sent != 4 {
		t.Errorf("%+v", r)
	}
}

// Core's replies must not change: no new field may appear without the flag.
func TestPublicFieldsStayOffNormalReplies(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte("ok")) }))
	defer ts.Close()
	fields := jsonFields(t, newParityHTTPService().PerformRequestWithTiming(context.Background(), &models.HTTPRequest{URL: ts.URL}))
	for _, f := range []string{"Public", "RemoteIP", "Protocol", "Timings", "BytesRead", "BodyCut"} {
		if _, ok := fields[f]; ok {
			t.Errorf("%s is in a normal reply", f)
		}
	}
}
