package services

import (
	"context"
	"errors"
	"fmt"
	"net"
	"sync"
	"sync/atomic"

	"action-delay-api-worker/models"

	"github.com/miekg/dns"
)

// nonPublicNets are ranges Go's IsGlobalUnicast accepts but that are not reachable public hosts:
// "this network", IETF protocol assignments (incl. 192.0.0.192 cloud metadata), benchmarking,
// reserved, deprecated site-local, Teredo, local-use NAT64 and discard-only.
var nonPublicNets = func() []*net.IPNet {
	var nets []*net.IPNet
	for _, c := range []string{"0.0.0.0/8", "192.0.0.0/24", "198.18.0.0/15", "240.0.0.0/4",
		"fec0::/10", "2001::/32", "64:ff9b:1::/48", "100::/64"} {
		_, n, _ := net.ParseCIDR(c)
		nets = append(nets, n)
	}
	return nets
}()

var nat64Prefix = net.ParseIP("64:ff9b::")

// embeddedIPv4 returns the IPv4 address an IPv6 transition address forwards to (NAT64 64:ff9b::/96,
// 6to4 2002::/16, IPv4-compatible ::/96), so the IPv4 address is what gets checked.
func embeddedIPv4(ip net.IP) net.IP {
	ip16 := ip.To16()
	if ip16 == nil || ip.To4() != nil {
		return nil
	}
	switch {
	case ip16[0] == 0x20 && ip16[1] == 0x02:
		return net.IPv4(ip16[2], ip16[3], ip16[4], ip16[5])
	case ip16[:12].Equal(nat64Prefix[:12]):
		return net.IPv4(ip16[12], ip16[13], ip16[14], ip16[15])
	case net.IP(ip16[:12]).Equal(make(net.IP, 12)) && !ip.IsLoopback() && !ip.IsUnspecified():
		return net.IPv4(ip16[12], ip16[13], ip16[14], ip16[15])
	}
	return nil
}

// isPublicIP returns true if the IP is globally routable.
// Rejects loopback, private (RFC 1918 / RFC 4193), link-local (169.254.0.0/16),
// CGNAT (100.64.0.0/10), multicast, unspecified, the reserved ranges above, and IPv6 transition
// addresses that embed a non-public IPv4 address.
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
	for _, n := range nonPublicNets {
		if n.Contains(ip) {
			return false
		}
	}
	if ip4 := embeddedIPv4(ip); ip4 != nil {
		return isPublicIP(ip4)
	}
	return ip.IsGlobalUnicast()
}

// allowedPrivateNets are the non-public ranges probes may still reach (config AllowedPrivateTargets,
// e.g. the e2e harness's network). Anything else non-public is refused, so a request cannot point a
// probe at the host's metadata endpoint, loopback services or the tailnet.
var allowedPrivateNets atomic.Pointer[[]*net.IPNet]

// SetAllowedPrivateTargets sets the non-public CIDRs probes may reach.
func SetAllowedPrivateTargets(cidrs []string) error {
	nets := make([]*net.IPNet, 0, len(cidrs))
	for _, c := range cidrs {
		_, n, err := net.ParseCIDR(c)
		if err != nil {
			return fmt.Errorf("AllowedPrivateTargets: %w", err)
		}
		nets = append(nets, n)
	}
	allowedPrivateNets.Store(&nets)
	return nil
}

// targetAllowed reports whether a probe may connect to ip.
func targetAllowed(ip net.IP) bool {
	if isPublicIP(ip) {
		return true
	}
	if nets := allowedPrivateNets.Load(); nets != nil {
		for _, n := range *nets {
			if n.Contains(ip) {
				return true
			}
		}
	}
	return false
}

// checkTargets refuses any IP literal (optionally with a port) among a probe's target, resolve
// override and DNS server that it may not reach. Hostnames pass: their answers are filtered once
// resolved (queryDNS).
func checkTargets(hosts ...string) error {
	for _, host := range hosts {
		if h, _, err := net.SplitHostPort(host); err == nil {
			host = h
		}
		if ip := net.ParseIP(host); ip != nil && !targetAllowed(ip) {
			return &refusedTargetError{fmt.Errorf("address %s is not a public routable IP", ip)}
		}
	}
	return nil
}

// Default DNS servers, tried in order until one answers: Google, Quad9 (9.9.9.11), Control D. The first two pass on
// part of our address, so CDNs answer with a server near us. Not Cloudflare's: when its network moved, the results of
// every other CDN moved with it. Quad9 doesn't answer in France.
var (
	defaultDNSServersV4 = []string{"8.8.8.8:53", "9.9.9.11:53", "76.76.2.0:53"}
	defaultDNSServersV6 = []string{"[2001:4860:4860::8888]:53", "[2620:fe::11]:53", "[2606:1a40::]:53"}
)

// SetDNSResolvers replaces the built-in resolvers (config DNSResolvers), for a host that cannot use
// them. IP addresses only, asked on port 53 in the order given; an empty list keeps the built-in ones.
func SetDNSResolvers(addrs []string) error {
	if len(addrs) == 0 {
		return nil
	}
	servers := make([]string, 0, len(addrs))
	for _, a := range addrs {
		if net.ParseIP(a) == nil {
			return fmt.Errorf("DNSResolvers: %q is not an IP address", a)
		}
		servers = append(servers, net.JoinHostPort(a, "53"))
	}
	defaultDNSServersV4, defaultDNSServersV6 = servers, nil
	return nil
}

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
	if err := checkTargets(host, dnsServer); err != nil {
		return nil, err
	}
	if ip := net.ParseIP(host); ip != nil {
		return []net.IP{ip}, nil
	}

	nt := models.NetTypeEither
	if netType != nil {
		nt = *netType
	}

	// Determine DNS servers to use
	servers := defaultDNSServers()
	if dnsServer != "" {
		serverHost, port := dnsServer, "53"
		if h, p, err := net.SplitHostPort(dnsServer); err == nil {
			serverHost, port = h, p
		}
		if net.ParseIP(serverHost) != nil {
			servers = []string{net.JoinHostPort(serverHost, port)}
		} else {
			// A named server goes through our filtered resolver, not the system one, so it cannot
			// point the query at an internal host (checkTargets only sees IP literals).
			ips, err := ResolveWithNetType(ctx, serverHost, nil)
			if err != nil {
				return nil, err
			}
			servers = make([]string, 0, len(ips))
			for _, ip := range ips {
				servers = append(servers, net.JoinHostPort(ip.String(), port))
			}
			if len(servers) == 0 {
				return nil, fmt.Errorf("DNS server %s resolved to no addresses", serverHost)
			}
		}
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
	// A resolver that could not answer (SERVFAIL, REFUSED, ...) is an error, so the caller moves on
	// to the next resolver and its retries apply. NXDOMAIN is an answer: the name has no addresses.
	if r.Rcode != dns.RcodeSuccess && r.Rcode != dns.RcodeNameError {
		return nil, &resolverRcodeError{server: server, fqdn: fqdn, rcode: r.Rcode}
	}

	var ips []net.IP
	for _, ans := range r.Answer {
		switch rr := ans.(type) {
		case *dns.A:
			if targetAllowed(rr.A) {
				ips = append(ips, rr.A)
			}
		case *dns.AAAA:
			if targetAllowed(rr.AAAA) {
				ips = append(ips, rr.AAAA)
			}
		}
	}
	return ips, nil
}

// resolverRcodeError is a resolver that was reached and answered with a failure code: a DNS
// failure, as opposed to not being able to reach a resolver at all.
type resolverRcodeError struct {
	server, fqdn string
	rcode        int
}

func (e *resolverRcodeError) Error() string {
	return fmt.Sprintf("resolver %s answered %s for %s", e.server, dns.RcodeToString[e.rcode], e.fqdn)
}

// resolveFailureKind classifies a failed resolution for the probe response.
func resolveFailureKind(err error) string {
	var rcodeErr *resolverRcodeError
	if errors.As(err, &rcodeErr) {
		return models.FailureDNS
	}
	return models.FailureConnect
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
