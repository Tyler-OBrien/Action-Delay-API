package services

import (
	"context"
	"fmt"
	"net"
	"strings"
	"sync"

	"action-delay-api-worker/models"

	"github.com/miekg/dns"
)

// isPublicIP returns true if the IP is globally routable.
// Rejects loopback, private (RFC 1918 / RFC 4193), link-local (169.254.0.0/16),
// CGNAT (100.64.0.0/10), multicast, and unspecified addresses.
func isPublicIP(ip net.IP) bool {
	if ip == nil {
		return false
	}
	if ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() ||
		ip.IsUnspecified() || ip.IsMulticast() {
		return false
	}
	// CGNAT 100.64.0.0/10 — not covered by net.IP.IsPrivate()
	if ip4 := ip.To4(); ip4 != nil && ip4[0] == 100 && ip4[1] >= 64 && ip4[1] <= 127 {
		return false
	}
	return ip.IsGlobalUnicast()
}

// Default DNS servers (Cloudflare + ControlD like the C# version), tried in order until one answers.
var (
	defaultDNSServersV4 = []string{"1.1.1.1:53", "76.76.2.0:53"}
	defaultDNSServersV6 = []string{"[2606:4700:4700::1111]:53", "[2606:1a40::]:53"}
)

func defaultDNSServers() []string {
	if IsIPv6Available() {
		return append(append([]string{}, defaultDNSServersV4...), defaultDNSServersV6...)
	}
	return defaultDNSServersV4
}

var (
	ipv6Once      sync.Once
	ipv6Available bool
)

// IsIPv6Available probes once whether the kernel supports IPv6 by attempting to
// listen on the IPv6 loopback. Same logic as x/net/nettest.SupportsIPv6.
func IsIPv6Available() bool {
	ipv6Once.Do(func() {
		ln, err := net.Listen("tcp6", "[::1]:0")
		if err == nil {
			ln.Close()
			ipv6Available = true
		}
	})
	return ipv6Available
}

func ResolveWithNetType(ctx context.Context, host string, netType *models.NetType) ([]net.IP, error) {
	return ResolveWithNetTypeAndServer(ctx, host, netType, "")
}

func ResolveWithNetTypeAndServer(ctx context.Context, host string, netType *models.NetType, dnsServer string) ([]net.IP, error) {
	// If it's already an IP, validate and return it
	if ip := net.ParseIP(host); ip != nil {
		if !isPublicIP(ip) {
			return nil, fmt.Errorf("resolved address %s is not a public routable IP", ip)
		}
		return []net.IP{ip}, nil
	}

	nt := models.NetTypeEither
	if netType != nil {
		nt = *netType
	}

	// Determine DNS servers to use
	servers := defaultDNSServers()
	if dnsServer != "" {
		server := dnsServer
		if net.ParseIP(server) != nil {
			server = net.JoinHostPort(server, "53")
		} else if !strings.Contains(server, ":") {
			server = server + ":53"
		}
		servers = []string{server}
	}

	client := new(dns.Client)
	fqdn := dns.Fqdn(host)

	var lastErr error
	for _, server := range servers {
		var ips []net.IP
		var err error
		switch nt {
		case models.NetTypeIPv4:
			ips, err = queryDNS(ctx, client, server, fqdn, dns.TypeA)
		case models.NetTypeIPv6:
			ips, err = queryDNS(ctx, client, server, fqdn, dns.TypeAAAA)
		default:
			// For "Either" mode: query BOTH A and AAAA concurrently (like C# version)
			ips, err = queryBothConcurrently(ctx, client, server, fqdn)
		}
		if err == nil {
			return ips, nil
		}
		lastErr = err
		if ctx.Err() != nil {
			break
		}
	}
	return nil, lastErr
}

func queryDNS(ctx context.Context, client *dns.Client, server, fqdn string, qtype uint16) ([]net.IP, error) {
	m := new(dns.Msg)
	m.SetQuestion(fqdn, qtype)
	m.RecursionDesired = true

	r, _, err := client.ExchangeContext(ctx, m, server)
	if err != nil {
		return nil, err
	}

	var ips []net.IP
	for _, ans := range r.Answer {
		switch rr := ans.(type) {
		case *dns.A:
			if isPublicIP(rr.A) {
				ips = append(ips, rr.A)
			}
		case *dns.AAAA:
			if isPublicIP(rr.AAAA) {
				ips = append(ips, rr.AAAA)
			}
		}
	}
	return ips, nil
}

func queryBothConcurrently(ctx context.Context, client *dns.Client, server, fqdn string) ([]net.IP, error) {
	if !IsIPv6Available() {
		return queryDNS(ctx, client, server, fqdn, dns.TypeA)
	}
	var wg sync.WaitGroup
	var v6, v4 []net.IP
	var v6Err, v4Err error

	// Query AAAA and A concurrently; IPv6 results come first, like the C# version.
	wg.Add(2)
	go func() { defer wg.Done(); v6, v6Err = queryDNS(ctx, client, server, fqdn, dns.TypeAAAA) }()
	go func() { defer wg.Done(); v4, v4Err = queryDNS(ctx, client, server, fqdn, dns.TypeA) }()
	wg.Wait()

	ips := append(v6, v4...)
	if len(ips) == 0 {
		if v6Err != nil {
			return nil, v6Err
		}
		return nil, v4Err
	}
	return ips, nil
}
