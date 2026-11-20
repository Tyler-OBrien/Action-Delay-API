package services

import (
	"context"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"sync/atomic"
	"testing"

	"action-delay-api-worker/config"
	"action-delay-api-worker/models"

	"github.com/miekg/dns"
)

// testAllowedTargets lets the package's tests reach their loopback servers.
var testAllowedTargets = []string{"127.0.0.0/8", "::1/128"}

func TestMain(m *testing.M) {
	if err := SetAllowedPrivateTargets(testAllowedTargets); err != nil {
		panic(err)
	}
	os.Exit(m.Run())
}

// withAllowedTargets sets the allowlist for one test and restores the loopback one after.
func withAllowedTargets(t *testing.T, cidrs ...string) {
	t.Helper()
	if err := SetAllowedPrivateTargets(cidrs); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = SetAllowedPrivateTargets(testAllowedTargets) })
}

func TestCheckTargets(t *testing.T) {
	withAllowedTargets(t, "10.20.0.0/16")
	cases := []struct {
		host    string
		allowed bool
	}{
		{"169.254.169.254", false},
		{"127.0.0.1", false},
		{"127.0.0.1:9466", false},
		{"[::1]:53", false},
		{"::ffff:10.0.0.1", false},
		{"10.0.0.1", false},
		{"192.168.1.1", false},
		{"100.100.100.100", false}, // tailnet / CGNAT
		{"fdaa::3", false},         // Fly 6PN
		{"fe80::1", false},
		{"0.0.0.0", false},
		{"0.1.2.3", false},             // "this network"
		{"192.0.0.192", false},         // Oracle cloud metadata
		{"240.0.0.1", false},           // reserved
		{"::7f00:1", false},            // IPv4-compatible 127.0.0.1
		{"64:ff9b::a9fe:a9fe", false},  // NAT64 169.254.169.254
		{"2002:7f00:1::", false},       // 6to4 127.0.0.1
		{"2001:0:4136:e378::1", false}, // Teredo
		{"fec0::1", false},             // site-local
		{"64:ff9b::808:808", true},     // NAT64 8.8.8.8
		{"2002:808:808::1", true},      // 6to4 8.8.8.8
		{"10.20.1.2", true},            // allowlisted
		{"1.1.1.1", true},
		{"1.1.1.1:53", true},
		{"2606:4700:4700::1111", true},
		{"[2606:4700:4700::1111]:53", true},
		{"example.com", true}, // hostnames are checked once resolved
		{"", true},
	}
	for _, c := range cases {
		if err := checkTargets(c.host); (err == nil) != c.allowed {
			t.Errorf("checkTargets(%q) = %v, want allowed=%v", c.host, err, c.allowed)
		}
	}
}

func TestSetAllowedPrivateTargetsRejectsBadCIDR(t *testing.T) {
	t.Cleanup(func() { _ = SetAllowedPrivateTargets(testAllowedTargets) })
	if err := SetAllowedPrivateTargets([]string{"10.0.0.1"}); err == nil {
		t.Fatal("expected an error for a CIDR without a prefix length")
	}
}

func TestHTTPRefusesPrivateTargets(t *testing.T) {
	var hits atomic.Int32
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { hits.Add(1) }))
	defer ts.Close()
	withAllowedTargets(t)
	svc := newParityHTTPService()

	for name, req := range map[string]*models.HTTPRequest{
		"literal URL":        {URL: ts.URL},
		"resolve override":   {URL: "http://example.com/", DNSResolveOverride: "169.254.169.254"},
		"custom DNS server":  {URL: "http://example.com/", CustomDNSServerOverride: "100.100.100.100"},
		"IPv6 loopback host": {URL: "http://[::1]:1/"},
	} {
		resp := svc.PerformRequestWithTiming(context.Background(), req)
		if resp.WasSuccess || !resp.ProxyFailure || resp.FailureKind != models.FailureInternal {
			t.Errorf("%s: WasSuccess=%v ProxyFailure=%v FailureKind=%q, want a refused internal failure (info %q)",
				name, resp.WasSuccess, resp.ProxyFailure, resp.FailureKind, resp.Info)
		}
	}
	if n := hits.Load(); n != 0 {
		t.Errorf("loopback server got %d requests, want 0", n)
	}
}

func TestDNSRefusesPrivateServer(t *testing.T) {
	withAllowedTargets(t)
	svc := NewDNSService(&config.Config{DisableLogsForErrors: true}, slog.New(slog.DiscardHandler))
	resp := svc.PerformLookup(context.Background(), &models.DNSRequest{QueryName: "example.com", QueryType: "A", DnsServer: "100.100.100.100"})
	if resp.FailureKind != models.FailureInternal || resp.ResponseCode != "Refused" {
		t.Errorf("FailureKind=%q ResponseCode=%q, want internal/Refused (info %q)", resp.FailureKind, resp.ResponseCode, resp.Info)
	}
}

func TestPingRefusesPrivateTargets(t *testing.T) {
	withAllowedTargets(t)
	svc := NewPingService(&config.Config{DisableLogsForErrors: true}, slog.New(slog.DiscardHandler))
	for _, req := range []*models.PingRequest{
		{Hostname: "169.254.169.254"},
		{Hostname: "example.com", CustomDNSServerOverride: "10.0.0.1"},
	} {
		resp := svc.PerformPing(context.Background(), req)
		if resp.WasSuccess || !resp.ProxyFailure || resp.FailureKind != models.FailureInternal {
			t.Errorf("%+v: got %+v, want a refused internal failure", req, resp)
		}
	}
}

func TestNamedDNSServerResolvesThroughFilteredResolver(t *testing.T) {
	withAllowedTargets(t, "127.0.0.0/8")
	pc, err := net.ListenPacket("udp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen udp: %v", err)
	}
	addr := pc.LocalAddr().String()
	_, port, _ := net.SplitHostPort(addr)
	serveDNS(t, &dns.Server{PacketConn: pc, Handler: dns.HandlerFunc(func(w dns.ResponseWriter, r *dns.Msg) {
		switch r.Question[0].Name {
		case "internal.test.":
			replyA(w, r, "10.9.9.9")
		case "dns.test.":
			replyA(w, r, "127.0.0.1")
		default:
			replyA(w, r, "1.2.3.4")
		}
	})})
	oldV4, oldV6 := defaultDNSServersV4, defaultDNSServersV6
	defaultDNSServersV4, defaultDNSServersV6 = []string{addr}, []string{addr}
	t.Cleanup(func() { defaultDNSServersV4, defaultDNSServersV6 = oldV4, oldV6 })
	v4 := models.NetTypeIPv4

	// A name that resolves to a private address must not be used as the DNS server.
	if _, err := ResolveWithNetTypeAndServer(context.Background(), "example.com", &v4, "internal.test:"+port); err == nil {
		t.Error("named DNS server resolving to 10.9.9.9 was used")
	}
	// An allowed name is resolved and then queried on the given port.
	ips, err := ResolveWithNetTypeAndServer(context.Background(), "example.com", &v4, "dns.test:"+port)
	if err != nil || len(ips) != 1 || !ips[0].Equal(net.ParseIP("1.2.3.4")) {
		t.Errorf("got %v, %v; want [1.2.3.4]", ips, err)
	}
}
