package services

import (
	"context"
	"net"
	"slices"
	"testing"
	"time"

	"action-delay-api-worker/models"

	"github.com/miekg/dns"
)

func TestResolveWithNetType(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// Test resolving a well-known domain - should get both A and AAAA
	ips, err := ResolveWithNetType(ctx, "one.one.one.one", nil)
	if err != nil {
		t.Skipf("Skipping test due to network error: %v", err)
	}
	if len(ips) == 0 {
		t.Error("Expected at least one IP address")
	}
}

func TestResolveWithNetTypeIPv4(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	netType := models.NetTypeIPv4
	ips, err := ResolveWithNetType(ctx, "one.one.one.one", &netType)
	if err != nil {
		t.Skipf("Skipping test due to network error: %v", err)
	}

	if len(ips) == 0 {
		t.Skip("No IPv4 addresses returned")
	}

	for _, ip := range ips {
		if ip.To4() == nil {
			t.Errorf("Expected IPv4 address, got: %s", ip.String())
		}
	}
}

func TestResolveWithNetTypeIPv6(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	netType := models.NetTypeIPv6
	ips, err := ResolveWithNetType(ctx, "one.one.one.one", &netType)
	if err != nil {
		t.Skipf("Skipping IPv6 test: %v", err)
	}

	if len(ips) == 0 {
		t.Skip("No IPv6 addresses returned")
	}

	for _, ip := range ips {
		if ip.To4() != nil {
			t.Errorf("Expected IPv6 address, got IPv4: %s", ip.String())
		}
	}
}

func TestResolveWithNetTypeDirectIP(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// Test that direct IP addresses are returned as-is
	ips, err := ResolveWithNetType(ctx, "1.1.1.1", nil)
	if err != nil {
		t.Fatalf("Failed to resolve IP: %v", err)
	}
	if len(ips) != 1 {
		t.Errorf("Expected 1 IP, got %d", len(ips))
	}
	if ips[0].String() != "1.1.1.1" {
		t.Errorf("Expected 1.1.1.1, got %s", ips[0].String())
	}
}

func TestResolveWithCustomDNSServer(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// Test with custom DNS server (Google DNS)
	ips, err := ResolveWithNetTypeAndServer(ctx, "one.one.one.one", nil, "8.8.8.8")
	if err != nil {
		t.Skipf("Skipping test due to network error: %v", err)
	}
	if len(ips) == 0 {
		t.Error("Expected at least one IP address")
	}
}

// A resolver that answers SERVFAIL has not resolved the name: the next resolver is asked instead
// of the probe failing as "no addresses".
func TestResolveMovesOnFromServfailResolver(t *testing.T) {
	withAllowedTargets(t, "127.0.0.0/8")
	listen := func(h dns.HandlerFunc) string {
		pc, err := net.ListenPacket("udp", "127.0.0.1:0")
		if err != nil {
			t.Fatalf("listen udp: %v", err)
		}
		serveDNS(t, &dns.Server{PacketConn: pc, Handler: h})
		return pc.LocalAddr().String()
	}
	broken := listen(func(w dns.ResponseWriter, r *dns.Msg) { replyRcode(w, r, dns.RcodeServerFailure) })
	working := listen(func(w dns.ResponseWriter, r *dns.Msg) { replyA(w, r, "1.2.3.4") })

	oldV4, oldV6 := defaultDNSServersV4, defaultDNSServersV6
	defaultDNSServersV4, defaultDNSServersV6 = []string{broken, working}, nil
	t.Cleanup(func() { defaultDNSServersV4, defaultDNSServersV6 = oldV4, oldV6 })
	v4 := models.NetTypeIPv4

	ips, err := ResolveWithNetType(context.Background(), "example.com", &v4)
	if err != nil || len(ips) != 1 || !ips[0].Equal(net.ParseIP("1.2.3.4")) {
		t.Errorf("got %v, %v; want [1.2.3.4] from the second resolver", ips, err)
	}

	defaultDNSServersV4 = []string{broken}
	if ips, err := ResolveWithNetType(context.Background(), "example.com", &v4); err == nil {
		t.Errorf("SERVFAIL from the only resolver returned %v with no error", ips)
	}
}

// DNSResolvers replaces every built-in resolver, IPv6 ones included, and keeps the order given.
func TestSetDNSResolvers(t *testing.T) {
	oldV4, oldV6 := defaultDNSServersV4, defaultDNSServersV6
	t.Cleanup(func() { defaultDNSServersV4, defaultDNSServersV6 = oldV4, oldV6 })
	builtIn := defaultDNSServers()

	if err := SetDNSResolvers(nil); err != nil || !slices.Equal(defaultDNSServers(), builtIn) {
		t.Errorf("no setting: got %v, %v; want the built-in resolvers", defaultDNSServers(), err)
	}
	if err := SetDNSResolvers([]string{"9.9.9.11", "resolver.example"}); err == nil || !slices.Equal(defaultDNSServers(), builtIn) {
		t.Errorf("a host name: got %v, %v; want an error and no change", defaultDNSServers(), err)
	}
	want := []string{"9.9.9.11:53", "8.8.8.8:53", "[2620:fe::11]:53"}
	if err := SetDNSResolvers([]string{"9.9.9.11", "8.8.8.8", "2620:fe::11"}); err != nil || !slices.Equal(defaultDNSServers(), want) {
		t.Errorf("got %v, %v; want %v", defaultDNSServers(), err, want)
	}
}
