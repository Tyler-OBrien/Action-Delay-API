// Package lookingglass is the public probe site: anyone can run an HTTP, DNS or ping check from
// our locations, within fixed limits. The checks themselves run in the edge workers, over NATS,
// under the rules the worker applies to requests marked Public (Action-Delay-API-Worker,
// services/public.go). This package decides who may ask for what, and how often.
package lookingglass

import (
	"errors"
	"fmt"
	"net/http"
	"net/netip"
	"net/url"
	"slices"
	"strings"
	"time"

	"golang.org/x/net/idna"
	"golang.org/x/net/publicsuffix"
)

// What a caller may choose from. The worker refuses anything else too.
var (
	Methods   = []string{"GET", "HEAD"}
	Records   = []string{"A", "AAAA", "CNAME", "MX", "NS", "TXT", "CAA", "SRV", "PTR", "SOA", "HTTPS", "DS", "DNSKEY"}
	Resolvers = []string{"1.1.1.1", "8.8.8.8", "9.9.9.9"}
)

const (
	typeHTTP = "http"
	typeDNS  = "dns"
	typePing = "ping"

	maxTargetLength = 2048
	maxPackets      = 10
	defaultPackets  = 4
	spreadSize      = 10
)

// Request is one run as a caller asks for it, and as it is shown back with the defaults filled in.
type Request struct {
	Type   string `json:"type"`
	Target string `json:"target"`
	// IPVersion is 4 or 6; 0 lets each location use what it has. Not for dns: the resolvers are IPv4.
	IPVersion int `json:"ipVersion"`
	// Locations holds location codes, region codes, "all" (the default), or "spread" for ten far apart.
	Locations []string `json:"locations"`
	Method    string   `json:"method,omitempty"`   // http
	Record    string   `json:"record,omitempty"`   // dns
	Resolver  string   `json:"resolver,omitempty"` // dns
	Packets   int      `json:"packets,omitempty"`  // ping
}

// Error is an answer other than a run. Code is stable, for programs; Message is for people.
type Error struct {
	Status     int
	Code       string
	Message    string
	RetryAfter time.Duration
}

func (e *Error) Error() string { return e.Message }

// Extensions puts the code and wait on GraphQL errors.
func (e *Error) Extensions() map[string]any {
	ext := map[string]any{"code": e.Code}
	if e.RetryAfter > 0 {
		ext["retryAfter"] = e.retrySeconds()
	}
	return ext
}

func (e *Error) retrySeconds() int { return int((e.RetryAfter + time.Second - 1) / time.Second) }

func invalid(format string, args ...any) *Error {
	return &Error{Status: http.StatusBadRequest, Code: "invalid_request", Message: fmt.Sprintf(format, args...)}
}

// normalize checks req and fills in its defaults, so that two ways of asking for the same thing
// come out equal. host is the name or address the run is aimed at.
func normalize(req Request) (clean Request, host string, err error) {
	clean = Request{Type: strings.ToLower(req.Type), IPVersion: req.IPVersion}
	if req.IPVersion != 0 && req.IPVersion != 4 && req.IPVersion != 6 {
		return clean, "", invalid("ipVersion must be 4 or 6, or left out for either")
	}
	target := strings.TrimSpace(req.Target)
	switch {
	case target == "":
		return clean, "", invalid("Enter a target")
	case len(target) > maxTargetLength:
		return clean, "", invalid("The target is longer than %d characters", maxTargetLength)
	}
	if err := onlyFor(clean.Type, req); err != nil {
		return clean, "", err
	}
	switch clean.Type {
	case typeHTTP:
		if clean.Method, err = choose("method", strings.ToUpper(req.Method), Methods); err != nil {
			return clean, "", err
		}
		clean.Target, host, err = normalizeURL(target)
	case typeDNS:
		if clean.IPVersion != 0 {
			return clean, "", invalid("ipVersion does not apply to dns")
		}
		if clean.Record, err = choose("record", strings.ToUpper(req.Record), Records); err != nil {
			return clean, "", err
		}
		if clean.Resolver, err = choose("resolver", req.Resolver, Resolvers); err != nil {
			return clean, "", err
		}
		host, err = normalizeQueryName(target, clean.Record)
		clean.Target = host
	case typePing:
		clean.Packets = req.Packets
		if clean.Packets == 0 {
			clean.Packets = defaultPackets
		}
		if clean.Packets < 1 || clean.Packets > maxPackets {
			return clean, "", invalid("packets must be 1 to %d", maxPackets)
		}
		host, err = normalizeHost(target)
		clean.Target = host
	default:
		return clean, "", invalid("type must be http, dns or ping")
	}
	if err != nil {
		return clean, "", err
	}
	if addr, parseErr := netip.ParseAddr(host); parseErr == nil && clean.IPVersion != 0 && (clean.IPVersion == 4) != addr.Is4() {
		return clean, "", invalid("%s is not an IPv%d address", addr, clean.IPVersion)
	}
	return clean, host, nil
}

// onlyFor refuses options that belong to another type, which would otherwise be dropped silently.
func onlyFor(kind string, req Request) error {
	for _, option := range []struct {
		name, kind string
		set        bool
	}{
		{"method", typeHTTP, req.Method != ""},
		{"record", typeDNS, req.Record != ""},
		{"resolver", typeDNS, req.Resolver != ""},
		{"packets", typePing, req.Packets != 0},
	} {
		if option.set && option.kind != kind {
			return invalid("%s only applies to %s", option.name, option.kind)
		}
	}
	return nil
}

func choose(name, value string, allowed []string) (string, error) {
	if value == "" {
		return allowed[0], nil
	}
	if !slices.Contains(allowed, value) {
		return "", invalid("%s must be one of %s", name, strings.Join(allowed, ", "))
	}
	return value, nil
}

func normalizeURL(target string) (clean, host string, err error) {
	if !strings.Contains(target, "://") {
		target = "https://" + target
	}
	u, parseErr := url.Parse(target)
	if parseErr != nil {
		return "", "", invalid("That is not a valid URL")
	}
	u.Scheme = strings.ToLower(u.Scheme)
	switch port := u.Port(); {
	case u.Scheme != "http" && u.Scheme != "https":
		return "", "", invalid("The URL must start with http:// or https://")
	case u.User != nil:
		return "", "", invalid("The URL must not hold a user name or password")
	case port != "" && port != "80" && port != "443":
		return "", "", invalid("Only ports 80 and 443 can be checked")
	case port == "80" && u.Scheme == "http", port == "443" && u.Scheme == "https":
		u.Host = strings.TrimSuffix(u.Host, ":"+port)
	}
	host, err = normalizeHost(u.Hostname())
	if err != nil {
		return "", "", err
	}
	port := u.Port()
	u.Host = host
	if strings.Contains(host, ":") {
		u.Host = "[" + host + "]"
	}
	if port != "" {
		u.Host += ":" + port
	}
	if u.Path == "" {
		u.Path = "/"
	}
	u.Fragment, u.RawFragment = "", ""
	return u.String(), host, nil
}

var hostProfile = idna.New(idna.MapForLookup(), idna.BidiRule(), idna.StrictDomainName(false))

// normalizeName returns name as it goes in a DNS query: lower case, punycode, no final dot.
func normalizeName(name string) (string, error) {
	ascii, err := hostProfile.ToASCII(strings.TrimSpace(name))
	ascii = strings.TrimSuffix(ascii, ".")
	if err != nil || ascii == "" || len(ascii) > 253 {
		return "", invalid("%q is not a valid name", name)
	}
	for label := range strings.SplitSeq(ascii, ".") {
		if label == "" || len(label) > 63 || strings.Trim(label, "abcdefghijklmnopqrstuvwxyz0123456789-_") != "" {
			return "", invalid("%q is not a valid name", name)
		}
	}
	return ascii, nil
}

// normalizeHost accepts a name with a dot in it or a public address. Addresses are looked at after
// the name has been mapped to ASCII, because that can turn a name into an address.
func normalizeHost(host string) (string, error) {
	host = strings.TrimSuffix(strings.TrimPrefix(strings.TrimSpace(host), "["), "]")
	if addr, err := netip.ParseAddr(host); err == nil {
		return publicAddress(addr)
	}
	name, err := normalizeName(host)
	if err != nil {
		return "", err
	}
	if addr, err := netip.ParseAddr(name); err == nil {
		return publicAddress(addr)
	}
	last := name[strings.LastIndexByte(name, '.')+1:]
	if last == name {
		return "", invalid("%q needs a domain, such as example.com", host)
	}
	if last[0] >= '0' && last[0] <= '9' { // 127.1 or 0x7f.1: no domain ends like that, but some resolvers read an address
		return "", invalid("%q is not a valid name or address", host)
	}
	return name, nil
}

// normalizeQueryName is the name a DNS check asks for. An address is turned into its reverse name
// for PTR, which is what people mean by it.
func normalizeQueryName(target, record string) (string, error) {
	addr, err := netip.ParseAddr(target)
	if err != nil {
		return normalizeName(target)
	}
	if record != "PTR" {
		return "", invalid("Enter a name; an address only works with PTR")
	}
	if _, err := publicAddress(addr); err != nil {
		return "", err
	}
	return reverseName(addr.Unmap()), nil
}

func reverseName(addr netip.Addr) string {
	bytes := addr.AsSlice()
	slices.Reverse(bytes)
	var b strings.Builder
	for _, v := range bytes {
		if addr.Is4() {
			fmt.Fprintf(&b, "%d.", v)
		} else {
			fmt.Fprintf(&b, "%x.%x.", v&0xf, v>>4)
		}
	}
	if addr.Is4() {
		return b.String() + "in-addr.arpa"
	}
	return b.String() + "ip6.arpa"
}

// Ranges that are not on the public internet, or that carry another address inside them. The
// worker has its own list and applies it to the address it connects to; this one is for a clear
// answer, and so that nothing of the sort is ever sent.
var reserved = prefixes(
	"0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12",
	"192.0.0.0/24", "192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15",
	"198.51.100.0/24", "203.0.113.0/24", "224.0.0.0/3",
	"2001::/23", "2001:db8::/32", "2002::/16", "3fff::/20",
)

var globalIPv6 = netip.MustParsePrefix("2000::/3")

func prefixes(list ...string) []netip.Prefix {
	out := make([]netip.Prefix, len(list))
	for i, p := range list {
		out[i] = netip.MustParsePrefix(p)
	}
	return out
}

func within(addr netip.Addr, list []netip.Prefix) bool {
	return slices.ContainsFunc(list, func(p netip.Prefix) bool { return p.Contains(addr) })
}

func publicAddress(addr netip.Addr) (string, error) {
	addr = addr.Unmap()
	if addr.Zone() != "" || within(addr, reserved) || addr.Is6() && !globalIPv6.Contains(addr) {
		return "", invalid("%s is not a public address", addr)
	}
	return addr.String(), nil
}

// targetKey groups hosts that belong to one owner, for the limit on runs against one target:
// the registrable domain, the IPv4 address, or the IPv6 /64.
func targetKey(host string) string {
	if addr, err := netip.ParseAddr(host); err == nil {
		return addressBlock(addr, 64).String()
	}
	if domain, err := publicsuffix.EffectiveTLDPlusOne(host); err == nil {
		return domain
	}
	return host
}

// clientKey is the block of addresses one person usually has: many connections get an IPv6 /56.
func clientKey(addr netip.Addr) netip.Prefix { return addressBlock(addr, 56) }

// addressBlock is an IPv4 address by itself, or the IPv6 network of that many bits around addr.
func addressBlock(addr netip.Addr, ipv6Bits int) netip.Prefix {
	addr = addr.Unmap().WithZone("")
	bits := 32
	if addr.Is6() {
		bits = ipv6Bits
	}
	prefix, _ := addr.Prefix(bits)
	return prefix
}

// blockList is what nobody may check.
type blockList struct {
	domains []string // with everything under them
	targets []netip.Prefix
}

func newBlockList(domains, targets []string) (blockList, error) {
	var b blockList
	for _, d := range domains {
		name, err := normalizeName(d)
		if err != nil {
			return b, fmt.Errorf("BlockedDomains: %w", err)
		}
		b.domains = append(b.domains, name)
	}
	for _, t := range targets {
		prefix, err := netip.ParsePrefix(t)
		if err != nil {
			return b, fmt.Errorf("BlockedTargets: %q is not a CIDR such as 192.0.2.0/24", t)
		}
		b.targets = append(b.targets, prefix)
	}
	return b, nil
}

var errBlocked = &Error{Status: http.StatusForbidden, Code: "blocked", Message: "Checks of this target are turned off, at its owner's request or because it is ours"}

// check covers names and literal addresses. A name that resolves to a blocked address is caught by
// the worker, which gets the same list with every probe.
func (b blockList) check(host string) error {
	if addr, err := netip.ParseAddr(host); err == nil {
		if within(addr, b.targets) {
			return errBlocked
		}
		return nil
	}
	for _, d := range b.domains {
		if host == d || strings.HasSuffix(host, "."+d) {
			return errBlocked
		}
	}
	return nil
}

func asError(err error) *Error {
	var e *Error
	if errors.As(err, &e) {
		return e
	}
	return &Error{Status: http.StatusInternalServerError, Code: "internal", Message: "Something went wrong on our side"}
}
