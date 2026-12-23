package services

import (
	"crypto/x509"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"strings"
	"time"

	"action-delay-api-worker/models"

	"github.com/miekg/dns"
)

// Rules for probes with Public set: the ones strangers ask for through the public probe site.
// They are fixed here, so nothing in a request (or a bug in the service that sent it) can loosen
// them. Every reply to such a probe has Public set too, which is how the service tells a worker
// that applies these rules from an older one that ignored the flag.
const (
	publicTimeoutMs      = 10_000
	publicDialTimeout    = 4 * time.Second // per address; there are at most two
	publicMaxBody        = 2 << 20         // response body bytes read before the connection is closed; about 1 MB more can be in flight
	publicMaxHeader      = 64 << 10        // response header bytes accepted
	publicMaxPings       = 10
	publicMaxDNSAnswers  = 50
	publicMaxConcurrency = 4
	publicUserAgent      = "ActionDelayProbe/1.0 (+https://probe.chaika.me/about)"
	publicMetricsHost    = "_public" // hosts strangers choose must not take the per-host series
)

// publicSlots bounds the public probes running at once, so they cannot crowd out measurements.
var publicSlots = make(chan struct{}, publicMaxConcurrency)

// acquirePublicSlot takes a slot without waiting: a wait would only make the answer late.
func acquirePublicSlot() (release func(), ok bool) {
	select {
	case publicSlots <- struct{}{}:
		return func() { <-publicSlots }, true
	default:
		return nil, false
	}
}

const publicBusyInfo = "this location is running as many public probes as it allows"

// publicPorts are the only ports a public HTTP probe may use. A var for the tests' servers.
var publicPorts = map[string]bool{"80": true, "443": true}

// publicDNSServers are the resolvers a public DNS probe may ask. A var for the tests' server.
var publicDNSServers = map[string]bool{"1.1.1.1": true, "8.8.8.8": true, "9.9.9.9": true}

// publicRoots is nil, which is the system's roots. A var for the tests' certificates.
var publicRoots *x509.CertPool

var publicDNSTypes = map[uint16]bool{
	dns.TypeA: true, dns.TypeAAAA: true, dns.TypeCNAME: true, dns.TypeMX: true, dns.TypeNS: true,
	dns.TypeTXT: true, dns.TypeCAA: true, dns.TypeSRV: true, dns.TypePTR: true, dns.TypeSOA: true,
	dns.TypeHTTPS: true, dns.TypeDS: true, dns.TypeDNSKEY: true,
}

func publicTimeout(timeoutMs *int) *int {
	t := min(requestTimeoutMs(timeoutMs, publicTimeoutMs), publicTimeoutMs)
	return &t
}

// publicHTTPRequest is the request a public probe sends. It is built from the few fields a caller
// may choose; everything else in req (headers, body, overrides, retries, reuse) is dropped.
func publicHTTPRequest(req *models.HTTPRequest) (*models.HTTPRequest, error) {
	u, err := url.Parse(req.URL)
	if err != nil {
		return nil, errors.New("invalid URL")
	}
	port := u.Port()
	switch u.Scheme {
	case "http":
		if port == "" {
			port = "80"
		}
	case "https":
		if port == "" {
			port = "443"
		}
	default:
		return nil, errors.New("only http and https URLs are allowed")
	}
	switch {
	case u.Hostname() == "":
		return nil, errors.New("the URL has no host")
	case u.User != nil:
		return nil, errors.New("a user name or password in the URL is not allowed")
	case !publicPorts[port]:
		return nil, fmt.Errorf("port %s is not allowed", port)
	}
	method := models.MethodGET
	if req.Method != nil {
		method = *req.Method
	}
	if method != models.MethodGET && method != models.MethodHEAD {
		return nil, fmt.Errorf("method %s is not allowed", method)
	}
	no, yes, none := false, true, 0
	return &models.HTTPRequest{
		URL:                      u.String(),
		Headers:                  map[string]string{"User-Agent": publicUserAgent, "Accept": "*/*"},
		TimeoutMs:                publicTimeout(req.TimeoutMs),
		RetriesCount:             &none,
		NetType:                  req.NetType,
		Method:                   &method,
		ReturnBody:               &no,
		ReturnBodyOnError:        &no,
		DisableAutoDecompression: &yes, // the body is only counted, so never expanded
		Public:                   true,
		BlockedTargets:           req.BlockedTargets,
	}, nil
}

// publicTargets narrows the addresses a public probe may use: never one of this host's own (that
// traffic stays on the machine, where the firewall lets everything through), never one in blocked,
// and at most one of each family, so a name with hundreds of records cannot make one probe knock
// on hundreds of hosts. Non-public addresses are already refused by the resolver and checkTargets.
func publicTargets(ips []net.IP, blocked []string) ([]net.IP, error) {
	own := ownAddresses()
	var v4, v6 net.IP
	var refused error
	for _, ip := range ips {
		if err := publicTargetError(ip, own, blocked); err != nil {
			refused = err
			continue
		}
		if ip.To4() != nil {
			if v4 == nil {
				v4 = ip
			}
		} else if v6 == nil {
			v6 = ip
		}
	}
	var out []net.IP
	if v6 != nil { // IPv6 first, like the resolver
		out = append(out, v6)
	}
	if v4 != nil {
		out = append(out, v4)
	}
	if len(out) == 0 && refused != nil {
		return nil, &refusedTargetError{refused}
	}
	return out, nil
}

// refusedTargetError is a target that may not be reached, as opposed to one that failed.
type refusedTargetError struct{ err error }

func (e *refusedTargetError) Error() string { return e.err.Error() }
func (e *refusedTargetError) Unwrap() error { return e.err }

func publicTargetError(ip net.IP, own map[netip.Addr]bool, blocked []string) error {
	addrs := []net.IP{ip}
	if v4 := embeddedIPv4(ip); v4 != nil {
		addrs = append(addrs, v4)
	}
	for _, a := range addrs {
		addr, ok := netip.AddrFromSlice(a)
		if !ok {
			return errors.New("invalid address")
		}
		addr = addr.Unmap()
		if own[addr] {
			return fmt.Errorf("address %s is not allowed", ip)
		}
		for _, b := range blocked {
			prefix, err := netip.ParsePrefix(b)
			if err != nil {
				return errors.New("the block list has an entry that is not a CIDR") // fail closed
			}
			if prefix.Contains(addr) {
				return fmt.Errorf("address %s is blocked", ip)
			}
		}
	}
	return nil
}

// ownAddresses is read for every probe: addresses can change while the worker runs. If they
// cannot be read the map is empty, and the other rules still hold. A var for the tests, whose
// servers are on this host.
var ownAddresses = func() map[netip.Addr]bool {
	own := make(map[netip.Addr]bool)
	addrs, err := net.InterfaceAddrs()
	if err != nil {
		return own
	}
	for _, a := range addrs {
		if n, ok := a.(*net.IPNet); ok {
			if addr, ok := netip.AddrFromSlice(n.IP); ok {
				own[addr.Unmap()] = true
			}
		}
	}
	return own
}

// publicFailure is the FailureKind of a public HTTP probe that got no answer, and the part of err
// worth showing a stranger.
func publicFailure(err error) (kind, info string) {
	var refused *refusedTargetError
	kind, info = classifyRequestError(err), publicErrorText(err)
	switch {
	case errors.As(err, &refused):
		kind = models.FailureRefused
	case strings.Contains(info, "response headers exceeded"), strings.Contains(info, "PROTOCOL_ERROR"):
		kind = models.FailureProtocol
	}
	return kind, info
}

const publicNoAddress = "no public address found" // the resolver leaves out any that are not public

// publicErrorText is the reason in err, without the addresses and ports of this host that Go puts
// in network errors.
func publicErrorText(err error) string {
	var opErr *net.OpError
	if errors.As(err, &opErr) && opErr.Err != nil {
		return strings.TrimPrefix(opErr.Err.Error(), "connect: ")
	}
	var urlErr *url.Error
	if errors.As(err, &urlErr) && urlErr.Err != nil {
		err = urlErr.Err
	}
	return strings.Replace(err.Error(), "no addresses found", publicNoAddress, 1)
}

func publicHTTP2() *http.HTTP2Config {
	// HTTP/2 lets the server send this much ahead of what has been read, so it adds to publicMaxBody.
	return &http.HTTP2Config{MaxReceiveBufferPerStream: 1 << 20, MaxReceiveBufferPerConnection: 1 << 20}
}

// httpTimings is the per-phase breakdown a public probe returns as numbers.
func httpTimings(dnsTime time.Duration, t httpPhaseTimings) *models.HTTPTimings {
	span := func(from, to time.Time) float64 {
		if from.IsZero() || to.IsZero() || to.Before(from) {
			return 0
		}
		return ms(to.Sub(from))
	}
	return &models.HTTPTimings{
		DnsMs:     ms(dnsTime),
		ConnectMs: span(t.connectStart, t.connectDone),
		TlsMs:     span(t.tlsStart, t.tlsDone),
		TtfbMs:    span(t.wroteRequest, t.gotFirstByte),
		BodyMs:    span(t.gotFirstByte, t.bodyReadDone),
	}
}
