package services

import (
	"context"
	"encoding/hex"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"action-delay-api-worker/config"
	"action-delay-api-worker/metrics"
	"action-delay-api-worker/models"

	"github.com/miekg/dns"
)

func decodeNSIDValue(nsid string) string {
	if nsid == "" {
		return ""
	}
	// miekg/dns commonly exposes NSID as a hex string. The C# version returns
	// NSIDOption.UTF8Data when it is valid UTF-8. We do the same here.
	// hex.DecodeString rejects non-hex chars and odd-length strings.
	b, err := hex.DecodeString(nsid)
	if err == nil && len(b) > 0 && utf8.Valid(b) {
		decoded := string(b)
		for _, r := range decoded {
			if !strconv.IsPrint(r) {
				return nsid
			}
		}
		return decoded
	}
	return nsid
}

// The C# worker reports DnsClient enum names; Core compares ResponseCode against "NoError".
var dnsClientResponseCodes = map[int]string{
	0: "NoError", 1: "FormatError", 2: "ServerFailure", 3: "NotExistentDomain", 4: "NotImplemented",
	5: "Refused", 6: "ExistingDomain", 7: "ExistingResourceRecordSet", 8: "MissingResourceRecordSet",
	9: "NotAuthorized", 10: "NotZone",
}

var dnsClientRecordTypes = map[uint16]string{
	1: "A", 2: "NS", 3: "MD", 4: "MF", 5: "CNAME", 6: "SOA", 7: "MB", 8: "MG", 9: "MR", 10: "NULL",
	11: "WKS", 12: "PTR", 13: "HINFO", 14: "MINFO", 15: "MX", 16: "TXT", 17: "RP", 18: "AFSDB",
	28: "AAAA", 33: "SRV", 35: "NAPTR", 37: "CERT", 41: "OPT", 43: "DS", 44: "SSHFP", 46: "RRSIG",
	47: "NSEC", 48: "DNSKEY", 50: "NSEC3", 51: "NSEC3PARAM", 52: "TLSA", 99: "SPF", 256: "URI", 257: "CAA",
}

var dnsClientClasses = map[uint16]string{1: "IN", 2: "CS", 3: "CH", 4: "HS"}

// dnsClientName renders an enum value the way .NET's Enum.ToString does: the name, or the number.
func dnsClientName[K int | uint16](names map[K]string, v K) string {
	if name, ok := names[v]; ok {
		return name
	}
	return strconv.Itoa(int(v))
}

// dnsTryTimeout caps one DNS query attempt, like DnsClient's per-try timeout.
const dnsTryTimeout = 2 * time.Second

// dnsServerPort is the port DnsServer queries are sent to; tests point it at a local server.
var dnsServerPort = "53"

type DNSService struct {
	cfg    *config.Config
	logger *slog.Logger
}

func NewDNSService(cfg *config.Config, logger *slog.Logger) *DNSService {
	return &DNSService{cfg: cfg, logger: logger.With("service", "dns")}
}

func dnsFailure(req *models.DNSRequest, responseCode, kind, info string) *models.DNSResponse {
	resp := models.FailedDNSResponse(req.QueryName, req.QueryType, info)
	resp.ResponseCode = responseCode
	resp.FailureKind = kind
	return resp
}

func (s *DNSService) PerformLookup(ctx context.Context, req *models.DNSRequest) *models.DNSResponse {
	if req.Public {
		return s.performPublic(ctx, req)
	}
	resp := s.lookup(ctx, req)
	answered := resp.ResponseTimeMs != nil
	latency := 0.0
	if answered {
		latency = *resp.ResponseTimeMs
		metrics.DNSResponse(req.DnsServer, resp.ResponseCode)
	}
	metrics.Observe("dns", req.DnsServer, resp.FailureKind, answered, latency)
	return resp
}

// performPublic runs a lookup a stranger asked for under the rules in public.go.
func (s *DNSService) performPublic(ctx context.Context, req *models.DNSRequest) *models.DNSResponse {
	resp := func() *models.DNSResponse {
		_, validName := dns.IsDomainName(req.QueryName)
		switch {
		case !validName || req.QueryName == "":
			return dnsFailure(req, "Refused", models.FailureRefused, "not a valid domain name")
		case !publicDNSServers[req.DnsServer]:
			return dnsFailure(req, "Refused", models.FailureRefused, "this DNS server is not allowed")
		case !publicDNSTypes[dns.StringToType[strings.ToUpper(req.QueryType)]]:
			return dnsFailure(req, "Refused", models.FailureRefused, "this record type is not allowed")
		}
		release, ok := acquirePublicSlot()
		if !ok {
			return dnsFailure(req, "Refused", models.FailureBusy, publicBusyInfo)
		}
		defer release()
		return s.lookup(ctx, &models.DNSRequest{
			QueryName: req.QueryName, QueryType: req.QueryType, DnsServer: req.DnsServer,
			TimeoutMs: publicTimeout(req.TimeoutMs), Public: true,
		})
	}()
	resp.Public = true
	latency := 0.0
	if resp.ResponseTimeMs != nil {
		latency = *resp.ResponseTimeMs
	}
	metrics.Observe("public_dns", publicMetricsHost, resp.FailureKind, resp.ResponseTimeMs != nil, latency)
	return resp
}

func (s *DNSService) lookup(ctx context.Context, req *models.DNSRequest) *models.DNSResponse {
	timeout := requestTimeoutMs(req.TimeoutMs, 5000)
	// One deadline for the whole lookup, server resolution and retries included (C#: one CTS).
	ctx, cancel := context.WithTimeout(ctx, time.Duration(timeout)*time.Millisecond)
	defer cancel()

	queryType, ok := dns.StringToType[strings.ToUpper(req.QueryType)]
	if !ok {
		return dnsFailure(req, "Refused", models.FailureInternal,
			fmt.Sprintf("Invalid QueryType: %s, trying to query %s via %s", req.QueryType, req.QueryName, req.DnsServer))
	}

	if err := checkTargets(req.DnsServer); err != nil {
		return dnsFailure(req, "Refused", models.FailureInternal, err.Error())
	}

	// Resolve DNS server address with retry (like C# version)
	var serverAddrs []string
	var err error
	for attempt := 0; attempt <= 6; attempt++ {
		if attempt > 0 {
			delay := time.Duration(max(50, attempt*50)) * time.Millisecond
			select {
			case <-ctx.Done():
				return dnsFailure(req, "ServerFailure", models.FailureTimeout, "Timeout on resolving DnsServer :(")
			case <-time.After(delay):
			}
		}
		serverAddrs, err = s.resolveDNSServer(ctx, req.DnsServer, req.NetType)
		if err == nil || ctx.Err() != nil {
			break
		}
	}
	if err != nil {
		if !s.cfg.DisableLogsForErrors {
			s.logger.Warn("failed to resolve DNS server", "error", err, "dnsServer", req.DnsServer)
		}
		if ctx.Err() != nil {
			return dnsFailure(req, "ServerFailure", models.FailureTimeout, "Timeout on resolving DnsServer :(")
		}
		return dnsFailure(req, "ServerFailure", resolveFailureKind(err),
			fmt.Sprintf("Internal Error when trying to resolve DnsServer into IP: %v", err))
	}
	if len(serverAddrs) == 0 {
		return dnsFailure(req, "ServerFailure", models.FailureDNS,
			fmt.Sprintf("Unable to resolve DNS server: %s, trying to query %s of %s", req.DnsServer, req.QueryType, req.QueryName))
	}

	// Build query
	m := new(dns.Msg)
	m.SetQuestion(dns.Fqdn(req.QueryName), queryType)
	m.RecursionDesired = true

	// Always send EDNS0 OPT (enables EDE, NSID, etc.).
	// Request NSID if configured (default true, like C#).
	o := new(dns.OPT)
	o.Hdr.Name = "."
	o.Hdr.Rrtype = dns.TypeOPT
	o.SetUDPSize(4096)
	if req.RequestNSID == nil || *req.RequestNSID {
		e := new(dns.EDNS0_NSID)
		e.Code = dns.EDNS0NSID
		o.Option = append(o.Option, e)
	}
	m.Extra = append(m.Extra, o)

	// Each try waits at most dnsTryTimeout so a lost UDP packet (answers come back fast or not at
	// all) is retried within TimeoutMs instead of using it all up; ctx still bounds the total.
	tryTimeout := min(time.Duration(timeout)*time.Millisecond, dnsTryTimeout)
	udp := &dns.Client{Timeout: tryTimeout}
	tcp := &dns.Client{Net: "tcp", Timeout: tryTimeout}

	// No server answered. A timeout is counted against the target. An error that came back at once
	// (unreachable, refused, malformed reply) is our failure to connect: the C# code name is kept
	// for display, but without the flag Core reads "ConnectionTimeout" as an rcode the target sent.
	unanswered := func(err error) *models.DNSResponse {
		var netErr net.Error
		if err == nil || errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &netErr) && netErr.Timeout()) {
			return dnsFailure(req, "ServerFailure", models.FailureTimeout, "Timeout :(")
		}
		if req.Public {
			return dnsFailure(req, "ConnectionTimeout", models.FailureConnect, publicErrorText(err))
		}
		return dnsFailure(req, "ConnectionTimeout", models.FailureConnect,
			fmt.Sprintf("Dns Error, Code: ConnectionTimeout, Message: %v", err))
	}

	// DNS query with retry (6 retries like C# version); error responses are retried too. Errors
	// that come back at once are retried until TimeoutMs, the same budget a timeout gets: seven
	// quick failures take about a second, and Core stops polling a location on a failed probe.
	var r *dns.Msg
	var latencyMs float64
	for attempt := 0; attempt <= 6 || err != nil; attempt++ {
		if attempt > 0 {
			metrics.Retry("dns", req.DnsServer)
			delay := time.Duration(min(max(50, attempt*50), 300)) * time.Millisecond
			select {
			case <-ctx.Done():
				return unanswered(err)
			case <-time.After(delay):
			}
		}
		var rtt time.Duration
		r, rtt, err = exchangeAny(ctx, udp, tcp, m, serverAddrs, req.DnsServer)
		latencyMs = ms(rtt)
		if err == nil && r != nil && r.Rcode == dns.RcodeSuccess {
			break
		}
		if ctx.Err() != nil || req.Public { // one try, whatever the answer was
			break
		}
	}

	if err != nil {
		if !s.cfg.DisableLogsForErrors {
			s.logger.Warn("DNS query failed", "error", err, "queryName", req.QueryName, "queryType", req.QueryType, "dnsServer", req.DnsServer, "timeoutMs", timeout)
		}
		return unanswered(err)
	}

	resp := models.NewDNSResponse()
	resp.QueryName = req.QueryName
	resp.QueryType = req.QueryType
	resp.ResponseCode = dnsClientName(dnsClientResponseCodes, r.Rcode)
	latencyMs = math3(latencyMs)
	resp.ResponseTimeMs = &latencyMs

	// Parse answers
	for _, ans := range r.Answer {
		answer := models.DNSAnswer{
			DomainName:  ans.Header().Name,
			TTL:         int(ans.Header().Ttl),
			RecordType:  dnsClientName(dnsClientRecordTypes, ans.Header().Rrtype),
			RecordClass: dnsClientName(dnsClientClasses, ans.Header().Class),
		}
		switch rr := ans.(type) {
		case *dns.A:
			answer.Value = rr.A.String()
		case *dns.AAAA:
			answer.Value = rr.AAAA.String()
		case *dns.CNAME:
			answer.Value = rr.Target
		case *dns.TXT:
			answer.Value = strings.Join(rr.Txt, "; ")
		case *dns.CAA:
			answer.Value = rr.Value
		case *dns.SRV:
			answer.Value = rr.Target
		case *dns.NS:
			answer.Value = rr.Ns
		case *dns.URI:
			answer.Value = rr.Target
		case *dns.PTR:
			answer.Value = rr.Ptr
		case *dns.MX:
			answer.Value = rr.Mx
		default:
			answer.Value = "Unknown record type"
		}
		if req.Public {
			if len(resp.Answers) == publicMaxDNSAnswers {
				break
			}
			// The whole record as text; the values above are the parts the C# worker returned
			answer.Value = strings.TrimPrefix(ans.String(), ans.Header().String())
			answer.RecordType = dns.TypeToString[ans.Header().Rrtype]
		}
		resp.Answers = append(resp.Answers, answer)
	}

	// Parse NSID from extra records
	for _, extra := range r.Extra {
		if opt, ok := extra.(*dns.OPT); ok {
			for _, o := range opt.Option {
				if nsid, ok := o.(*dns.EDNS0_NSID); ok {
					resp.NSID = decodeNSIDValue(nsid.Nsid)
				}
				if ede, ok := o.(*dns.EDNS0_EDE); ok {
					resp.Info = ede.String()
				}
			}
		}
	}

	if s.cfg.EnableLogsForAllRequests {
		s.logger.Info("DNS lookup completed",
			"queryName", req.QueryName,
			"queryType", req.QueryType,
			"dnsServer", req.DnsServer,
			"responseCode", resp.ResponseCode,
			"answers", len(resp.Answers),
			"latencyMs", latencyMs)
	}

	return resp
}

// math3 rounds to 3 decimals like the C# worker's Math.Round(latencyMs, 3).
func math3(v float64) float64 {
	return float64(int64(v*1000+0.5)) / 1000
}

// perAddressContext gives the next of remaining addresses its share of ctx's time, so an
// unreachable address (e.g. IPv6 where IPv6 UDP is dropped) cannot use up the whole deadline
// before the next one is tried.
func perAddressContext(ctx context.Context, remaining int) (context.Context, context.CancelFunc) {
	deadline, ok := ctx.Deadline()
	if !ok || remaining <= 1 {
		return context.WithCancel(ctx)
	}
	return context.WithTimeout(ctx, time.Until(deadline)/time.Duration(remaining))
}

// exchangeAny asks each server address in turn until one answers, like DnsClient moving on to
// its next name server. A truncated UDP answer is asked again over TCP (DnsClient's UseTcpFallback).
// The duration is the answering address's alone (its TCP retry included): time lost waiting on an
// address that never answered is not the server's response time.
func exchangeAny(ctx context.Context, udp, tcp *dns.Client, m *dns.Msg, servers []string, label string) (*dns.Msg, time.Duration, error) {
	var lastErr error
	for i, addr := range servers {
		// Each server gets its share of the remaining time, so an unreachable one (e.g. an IPv6
		// address where IPv6 UDP is dropped) does not use up the whole deadline.
		attemptCtx, cancel := perAddressContext(ctx, len(servers)-i)
		start := time.Now()
		r, _, err := udp.ExchangeContext(attemptCtx, m, addr)
		if err == nil && r != nil && r.Truncated {
			r, _, err = tcp.ExchangeContext(attemptCtx, m, addr)
		}
		rtt := time.Since(start)
		cancel()
		if err == nil {
			return r, rtt, nil
		}
		if netErr, ok := err.(net.Error); ok && netErr.Timeout() && ctx.Err() == nil {
			metrics.DNSUnanswered(label)
		}
		lastErr = err
		if ctx.Err() != nil {
			break
		}
	}
	return nil, 0, lastErr
}

// resolveDNSServer returns every address DnsServer resolves to, in resolver order (IPv6 first);
// an empty list with no error means the name resolved to nothing.
func (s *DNSService) resolveDNSServer(ctx context.Context, server string, netType *models.NetType) ([]string, error) {
	// Check if already an IP
	if ip := net.ParseIP(server); ip != nil {
		return []string{net.JoinHostPort(server, dnsServerPort)}, nil
	}

	// Resolve hostname
	ips, err := ResolveWithNetType(ctx, server, netType)
	if err != nil {
		return nil, err
	}
	addrs := make([]string, 0, len(ips))
	for _, ip := range ips {
		addrs = append(addrs, net.JoinHostPort(ip.String(), dnsServerPort))
	}
	return addrs, nil
}
