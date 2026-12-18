package services

import (
	"context"
	"log/slog"
	"net"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"action-delay-api-worker/config"
	"action-delay-api-worker/models"

	"github.com/miekg/dns"
)

// startDNS serves udpHandler (and tcpHandler, if set) on one local port and points DnsServer
// lookups at that port for the rest of the test.
func startDNS(t *testing.T, udpHandler, tcpHandler dns.HandlerFunc) {
	t.Helper()
	pc, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen udp: %v", err)
	}
	_, port, _ := net.SplitHostPort(pc.LocalAddr().String())
	serveDNS(t, &dns.Server{PacketConn: pc, Handler: udpHandler})
	if tcpHandler != nil {
		l, err := net.Listen("tcp", "127.0.0.1:"+port)
		if err != nil {
			t.Skipf("tcp port %s busy: %v", port, err)
		}
		serveDNS(t, &dns.Server{Listener: l, Handler: tcpHandler})
	}
	old := dnsServerPort
	dnsServerPort = port
	t.Cleanup(func() { dnsServerPort = old })
}

func serveDNS(t *testing.T, srv *dns.Server) {
	started := make(chan struct{})
	srv.NotifyStartedFunc = func() { close(started) }
	go func() { _ = srv.ActivateAndServe() }()
	<-started
	t.Cleanup(func() { _ = srv.Shutdown() })
}

func replyA(w dns.ResponseWriter, r *dns.Msg, ip string) {
	m := new(dns.Msg)
	m.SetReply(r)
	m.Answer = append(m.Answer, &dns.A{
		Hdr: dns.RR_Header{Name: r.Question[0].Name, Rrtype: dns.TypeA, Class: dns.ClassINET, Ttl: 300},
		A:   net.ParseIP(ip),
	})
	_ = w.WriteMsg(m)
}

func replyRcode(w dns.ResponseWriter, r *dns.Msg, code int) {
	m := new(dns.Msg)
	m.SetRcode(r, code)
	_ = w.WriteMsg(m)
}

func lookup(name, qtype string, timeoutMs int) (*models.DNSResponse, time.Duration) {
	svc := NewDNSService(&config.Config{DisableLogsForErrors: true}, slog.New(slog.DiscardHandler))
	start := time.Now()
	resp := svc.PerformLookup(context.Background(), &models.DNSRequest{
		QueryName: name, QueryType: qtype, DnsServer: "127.0.0.1", TimeoutMs: &timeoutMs,
	})
	return resp, time.Since(start)
}

// C#: answers come back as DnsClient renders them - FQDN with trailing dot, enum names for
// type and class.
func TestDNSParity_AnswerFields(t *testing.T) {
	startDNS(t, func(w dns.ResponseWriter, r *dns.Msg) { replyA(w, r, "192.0.2.1") }, nil)

	resp, _ := lookup("ok.test", "A", 2000)

	p := newParity(t, "")
	p.eq("ProxyFailure", resp.ProxyFailure, false)
	p.eq("answers", len(resp.Answers), 1)
	if len(resp.Answers) == 1 {
		a := resp.Answers[0]
		p.eq("DomainName", a.DomainName, "ok.test.")
		p.eq("TTL", a.TTL, 300)
		p.eq("RecordType", a.RecordType, "A")
		p.eq("RecordClass", a.RecordClass, "IN")
		p.eq("Value", a.Value, "192.0.2.1")
	}
	p.done()
}

// C#: ResponseCode is DnsHeaderResponseCode.ToString() - "NoError", "NotExistentDomain".
// Core's Google and Bunny DNS jobs compare against the literal "NoError".
func TestDNSParity_ResponseCodeNames(t *testing.T) {
	startDNS(t, func(w dns.ResponseWriter, r *dns.Msg) {
		if r.Question[0].Name == "nx.test." {
			replyRcode(w, r, dns.RcodeNameError)
			return
		}
		replyA(w, r, "192.0.2.1")
	}, nil)

	ok, _ := lookup("ok.test", "A", 5000)
	nx, _ := lookup("nx.test", "A", 5000)

	p := newParity(t, "")
	p.eq("NOERROR ResponseCode", ok.ResponseCode, "NoError")
	p.eq("NXDOMAIN ResponseCode", nx.ResponseCode, "NotExistentDomain")
	p.eq("NXDOMAIN ProxyFailure", nx.ProxyFailure, false)
	p.done()
}

// C#: error responses are retried (OrResult r.HasError) and ResponseTimeMs is the stopwatch
// around the attempt that produced the answer.
func TestDNSParity_RetriesServfailAndTimesLastAttempt(t *testing.T) {
	var hits atomic.Int32
	startDNS(t, func(w dns.ResponseWriter, r *dns.Msg) {
		if hits.Add(1) <= 2 {
			replyRcode(w, r, dns.RcodeServerFailure)
			return
		}
		time.Sleep(80 * time.Millisecond)
		replyA(w, r, "192.0.2.1")
	}, nil)

	resp, _ := lookup("ok.test", "A", 5000)

	p := newParity(t, "")
	p.eq("attempts", hits.Load(), 3)
	p.eq("answers", len(resp.Answers), 1)
	got := -1.0
	if resp.ResponseTimeMs != nil {
		got = *resp.ResponseTimeMs
	}
	p.ok(got >= 80 && got < 140, "ResponseTimeMs = %.1f, C# gives ~80 (last attempt only)", got)
	p.done()
}

// C#: a timed-out lookup is a ProxyFailure with ResponseCode "ServerFailure", FailureKind "Timeout".
func TestDNSParity_TimeoutShape(t *testing.T) {
	startDNS(t, func(w dns.ResponseWriter, r *dns.Msg) {}, nil)

	resp, _ := lookup("slow.test", "A", 300)
	m := jsonFields(t, resp)

	p := newParity(t, "")
	p.eq("ProxyFailure", resp.ProxyFailure, true)
	p.eq("Info", resp.Info, "Timeout :(")
	p.eq("ResponseCode", resp.ResponseCode, "ServerFailure")
	p.eq("FailureKind", m["FailureKind"], "timeout")
	p.done()
}

// C#: one CancellationTokenSource(TimeoutMs) covers the whole lookup, retries included.
func TestDNSParity_TimeoutBoundsDuration(t *testing.T) {
	startDNS(t, func(w dns.ResponseWriter, r *dns.Msg) {}, nil)

	_, elapsed := lookup("slow.test", "A", 300)

	p := newParity(t, "")
	p.ok(elapsed >= 300*time.Millisecond && elapsed < 550*time.Millisecond, "gave up after %v, C# gives up at ~300ms", elapsed)
	p.done()
}

// C#: DnsClient's UseTcpFallback (on by default) re-asks over TCP when the UDP answer is truncated.
func TestDNSParity_TruncatedFallsBackToTCP(t *testing.T) {
	startDNS(t,
		func(w dns.ResponseWriter, r *dns.Msg) {
			m := new(dns.Msg)
			m.SetReply(r)
			m.Truncated = true
			_ = w.WriteMsg(m)
		},
		func(w dns.ResponseWriter, r *dns.Msg) { replyA(w, r, "192.0.2.1") })

	resp, _ := lookup("big.test", "A", 2000)

	p := newParity(t, "")
	p.eq("answers", len(resp.Answers), 1)
	p.done()
}

// C#: an unknown QueryType is refused before any query - ResponseCode "Refused", FailureKind "Internal".
func TestDNSParity_InvalidQueryType(t *testing.T) {
	resp, _ := lookup("ok.test", "NOTATYPE", 1000)
	m := jsonFields(t, resp)

	p := newParity(t, "")
	p.eq("ProxyFailure", resp.ProxyFailure, true)
	p.ok(strings.HasPrefix(resp.Info, "Invalid QueryType: NOTATYPE"), "Info = %q", resp.Info)
	p.eq("ResponseCode", resp.ResponseCode, "Refused")
	p.eq("FailureKind", m["FailureKind"], "internal")
	p.done()
}

// A lost UDP packet is retried within TimeoutMs: answers come back fast or not at all, so one
// try must not wait out the whole budget.
func TestDNS_LostPacketRetriedWithinTimeout(t *testing.T) {
	var hits atomic.Int32
	startDNS(t, func(w dns.ResponseWriter, r *dns.Msg) {
		if hits.Add(1) == 1 {
			return // first query "lost"
		}
		replyA(w, r, "192.0.2.1")
	}, nil)

	resp, elapsed := lookup("lossy.test", "A", 5000)

	p := newParity(t, "")
	p.eq("ResponseCode", resp.ResponseCode, "NoError")
	p.eq("answers", len(resp.Answers), 1)
	p.ok(elapsed > dnsTryTimeout && elapsed < dnsTryTimeout+time.Second, "took %v, want one try timeout plus a retry", elapsed)
	p.done()
}

// Errors that come back at once (here a closed port) are retried until TimeoutMs, like a lost
// packet is: Core stops polling a location on a failed probe, so a second of refusals must not
// end it. If the server never comes up, the failure is ours to connect, not the target timing out.
func TestDNS_ImmediateErrorsRetriedUntilTimeout(t *testing.T) {
	pc, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen udp: %v", err)
	}
	_, port, _ := net.SplitHostPort(pc.LocalAddr().String())
	pc.Close()
	old := dnsServerPort
	dnsServerPort = port
	t.Cleanup(func() { dnsServerPort = old })

	resp, elapsed := lookup("down.test", "A", 1500)
	p := newParity(t, "")
	p.eq("down: ProxyFailure", resp.ProxyFailure, true)
	p.eq("down: FailureKind", resp.FailureKind, models.FailureConnect)
	p.eq("down: ResponseCode", resp.ResponseCode, "ConnectionTimeout")
	p.ok(elapsed > 1400*time.Millisecond, "gave up after %v, want the whole 1.5s budget", elapsed)

	// Down for longer than seven quick tries take (about a second), then answering.
	time.AfterFunc(1300*time.Millisecond, func() {
		pc, err := net.ListenPacket("udp", "127.0.0.1:"+port)
		if err != nil {
			return
		}
		serveDNS(t, &dns.Server{PacketConn: pc, Handler: dns.HandlerFunc(func(w dns.ResponseWriter, r *dns.Msg) { replyA(w, r, "192.0.2.1") })})
	})
	resp, _ = lookup("blip.test", "A", 5000)
	p.eq("blip: ResponseCode", resp.ResponseCode, "NoError")
	p.eq("blip: answers", len(resp.Answers), 1)
	p.done()
}
