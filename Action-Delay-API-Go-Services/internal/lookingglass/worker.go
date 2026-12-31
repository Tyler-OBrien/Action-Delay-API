package lookingglass

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/netip"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/nats-io/nats.go"
)

// Asker sends one request to a location's worker and waits for the reply.
type Asker interface {
	Ask(ctx context.Context, subject string, request, reply any) error
}

// NATS is the Asker used in production.
type NATS struct{ Conn *nats.Conn }

func (n NATS) Ask(ctx context.Context, subject string, request, reply any) error {
	body, err := json.Marshal(request)
	if err != nil {
		return err
	}
	msg, err := n.Conn.RequestWithContext(ctx, subject, body)
	if err != nil {
		return err
	}
	return json.Unmarshal(msg.Data, reply)
}

// The parts of the worker's models (Action-Delay-API-Worker/models) that public probes use.
type (
	httpRequest struct {
		URL            string
		Method         int
		NetType        int
		Public         bool
		BlockedTargets []string `json:",omitempty"`
	}
	httpReply struct {
		Public            bool
		StatusCode        int
		FailureKind, Info string
		Headers           map[string]string
		RemoteIP          string
		Protocol          string
		BytesRead         int64
		BodyCut           string
		Timings           *struct{ DnsMs, ConnectMs, TlsMs, TtfbMs, BodyMs float64 }
	}
	dnsRequest struct {
		QueryName, QueryType, DnsServer string
		NetType                         int
		Public                          bool
	}
	dnsReply struct {
		Public                          bool
		ResponseCode, FailureKind, Info string
		Answers                         []struct {
			DomainName, RecordType, Value string
			TTL                           int
		}
		ResponseTimeMs *float64
	}
	pingRequest struct {
		Hostname       string
		PingCount      int
		NetType        int
		Public         bool
		BlockedTargets []string `json:",omitempty"`
	}
	pingReply struct {
		Public                                                  bool
		WasSuccess                                              bool
		FailureKind, Info, RemoteIP                             string
		Sent, Received                                          int
		ResponseTimeMsMin, ResponseTimeMsAvg, ResponseTimeMsMax float64
	}
)

// Result is one location's part of a run.
type Result struct {
	Location string `json:"location"`
	// Status is pending, ok (the target answered, whatever it said) or failed.
	Status string `json:"status"`
	// Ms is the number to compare: the time to the first byte for http, with DNS and connecting;
	// the time to the answer for dns; the average for ping.
	Ms    float64     `json:"ms,omitempty"`
	Error *Failure    `json:"error,omitempty"`
	HTTP  *HTTPResult `json:"http,omitempty"`
	DNS   *DNSResult  `json:"dns,omitempty"`
	Ping  *PingResult `json:"ping,omitempty"`
}

const (
	statusPending = "pending"
	statusOK      = "ok"
	statusFailed  = "failed"
)

// outcome is the result in a line, without its time.
func (r Result) outcome() string {
	switch {
	case r.Status == statusPending:
		return "not finished yet"
	case r.HTTP != nil && r.Error == nil:
		t := r.HTTP.Timings
		text := fmt.Sprintf("%d over %s from %s (lookup %s, connect %s, TLS %s, wait %s)", r.HTTP.StatusCode, r.HTTP.Protocol, r.HTTP.RemoteIP,
			milliseconds(t.DNS), milliseconds(t.Connect), milliseconds(t.TLS), milliseconds(t.FirstByte))
		if r.HTTP.BodyCut == "error" {
			text += ", but the body broke off"
		}
		return text
	case r.DNS != nil && r.Error == nil:
		var values []string
		for _, a := range r.DNS.Answers {
			values = append(values, a.Type+" "+a.Value)
		}
		if len(values) == 0 {
			return r.DNS.Code + ", no answers"
		}
		return r.DNS.Code + ": " + strings.Join(values, ", ")
	case r.Ping != nil && r.Ping.Received > 0:
		return fmt.Sprintf("%d of %d packets came back from %s (%s to %s)", r.Ping.Received, r.Ping.Sent, r.Ping.RemoteIP, milliseconds(r.Ping.Min), milliseconds(r.Ping.Max))
	case r.Error != nil:
		return "failed (" + r.Error.Kind + "): " + r.Error.Message
	}
	return "failed"
}

func milliseconds(ms float64) string {
	if ms < 10 {
		return fmt.Sprintf("%.1f ms", ms)
	}
	return fmt.Sprintf("%.0f ms", ms)
}

// sorted puts failures first, then what has not finished, then answers from fastest to slowest.
func sorted(results []Result) []Result {
	order := map[string]int{statusFailed: 0, statusPending: 1, statusOK: 2}
	return slices.SortedStableFunc(slices.Values(results), func(a, b Result) int {
		return cmp.Or(cmp.Compare(order[a.Status], order[b.Status]), cmp.Compare(a.Ms, b.Ms))
	})
}

// Failure says why a location has no answer. Kind is one of timeout, connect, dns, tls, protocol,
// refused, busy, offline and internal.
type Failure struct {
	Kind    string `json:"kind"`
	Message string `json:"message"`
}

type HTTPResult struct {
	StatusCode int      `json:"statusCode"`
	Protocol   string   `json:"protocol"`
	RemoteIP   string   `json:"remoteIp"`
	Timings    Timings  `json:"timings"`
	Headers    []Header `json:"headers"`
	// HeadersCut says some headers were left out because there were too many.
	HeadersCut bool `json:"headersCut,omitempty"`
	// BytesRead is how much of the body, as sent, was read before the end or the 2 MB cap.
	BytesRead int64 `json:"bytesRead"`
	// BodyCut says why reading stopped before the end.
	BodyCut string `json:"bodyCut,omitempty" jsonschema:"Set when reading the body stopped before its end: size (at 2 MB), time (it took too long) or error (it broke off)."`
}

// Timings are the phases of a request in milliseconds.
type Timings struct {
	DNS       float64 `json:"dns"`
	Connect   float64 `json:"connect"`
	TLS       float64 `json:"tls"`
	FirstByte float64 `json:"firstByte"`
	Body      float64 `json:"body"`
}

type Header struct {
	Name  string `json:"name"`
	Value string `json:"value"`
}

type DNSResult struct {
	Code    string   `json:"code"`
	Answers []Answer `json:"answers"`
}

type Answer struct {
	Name  string `json:"name"`
	Type  string `json:"type"`
	TTL   int    `json:"ttl"`
	Value string `json:"value"`
}

type PingResult struct {
	RemoteIP string  `json:"remoteIp"`
	Sent     int     `json:"sent"`
	Received int     `json:"received"`
	Min      float64 `json:"min"`
	Avg      float64 `json:"avg"`
	Max      float64 `json:"max"`
}

var errNoRules = errors.New("the reply does not say Public")

func netType(ipVersion int, l Location) int {
	switch {
	case ipVersion == 4, ipVersion == 0 && !l.IPv6:
		return 1
	case ipVersion == 6:
		return 2
	}
	return 0
}

// probe runs one location's part of a run. received is how many bytes it may have cost there.
// err is errNoRules when the worker is not one that may be used.
func probe(ctx context.Context, asker Asker, req Request, l Location, blocked []string) (result Result, received int64, err error) {
	result = Result{Location: l.Code, Status: statusOK}
	fail := func(kind, message string) {
		result.Status, result.Error = statusFailed, &Failure{kind, clip(message, 300)}
	}
	switch req.Type {
	case typeHTTP:
		method := 0
		if req.Method == "HEAD" {
			method = 6
		}
		var r httpReply
		err = asker.Ask(ctx, "HTTP-"+l.Code, httpRequest{URL: req.Target, Method: method, NetType: netType(req.IPVersion, l), Public: true, BlockedTargets: blocked}, &r)
		if received = r.BytesRead; r.BodyCut == "size" || r.BodyCut == "error" {
			received += inFlightWhenCut
		}
		switch {
		case err != nil:
		case !r.Public:
			err = errNoRules
		case r.FailureKind != "":
			fail(r.FailureKind, r.Info)
		default:
			result.HTTP = httpResult(r)
			t := result.HTTP.Timings
			result.Ms = math.Round((t.DNS+t.Connect+t.TLS+t.FirstByte)*1000) / 1000
		}
	case typeDNS:
		var r dnsReply
		err = asker.Ask(ctx, "DNS-"+l.Code, dnsRequest{QueryName: req.Target, QueryType: req.Record, DnsServer: req.Resolver, NetType: 1, Public: true}, &r)
		switch {
		case err != nil:
		case !r.Public:
			err = errNoRules
		case r.ResponseTimeMs == nil:
			fail(cmp.Or(r.FailureKind, "internal"), r.Info)
		default:
			result.DNS, result.Ms = dnsResult(r), *r.ResponseTimeMs
		}
	case typePing:
		var r pingReply
		err = asker.Ask(ctx, "PING-"+l.Code, pingRequest{Hostname: req.Target, PingCount: req.Packets, NetType: netType(req.IPVersion, l), Public: true, BlockedTargets: blocked}, &r)
		if err == nil && !r.Public {
			err = errNoRules
		}
		if err == nil {
			if r.Sent > 0 {
				result.Ping = &PingResult{r.RemoteIP, r.Sent, r.Received, r.ResponseTimeMsMin, r.ResponseTimeMsAvg, r.ResponseTimeMsMax}
			}
			if result.Ms = r.ResponseTimeMsAvg; !r.WasSuccess {
				fail(cmp.Or(r.FailureKind, "internal"), r.Info)
			}
		}
	}
	switch {
	case err == nil:
	case errors.Is(err, errNoRules):
		fail("offline", "This location cannot take checks right now")
	case errors.Is(err, nats.ErrNoResponders), errors.Is(err, nats.ErrConnectionClosed):
		fail("offline", "This location is not connected right now")
	case errors.Is(err, context.DeadlineExceeded), errors.Is(err, nats.ErrTimeout):
		fail("offline", "This location did not answer in time")
	default:
		fail("internal", "This location's answer could not be read")
	}
	return result, received, err
}

func httpResult(r httpReply) *HTTPResult {
	out := &HTTPResult{StatusCode: r.StatusCode, Protocol: r.Protocol, RemoteIP: r.RemoteIP, BytesRead: r.BytesRead, BodyCut: r.BodyCut, Headers: []Header{}}
	if t := r.Timings; t != nil {
		out.Timings = Timings{t.DnsMs, t.ConnectMs, t.TlsMs, t.TtfbMs, t.BodyMs}
	}
	names := make([]string, 0, len(r.Headers))
	for name := range r.Headers {
		names = append(names, name)
	}
	slices.SortFunc(names, func(a, b string) int { return strings.Compare(strings.ToLower(a), strings.ToLower(b)) })
	left := maxResultTextLength
	for _, name := range names {
		value := r.Headers[name]
		if len(out.Headers) == maxHeadersKept || left <= len(name) {
			out.HeadersCut = true
			break
		}
		clipped := clip(value, left-len(name))
		out.HeadersCut = out.HeadersCut || clipped != value
		left -= len(name) + len(clipped)
		out.Headers = append(out.Headers, Header{strings.Clone(name), clipped})
	}
	return out
}

var dnsCodes = map[string]string{
	"NoError": "NOERROR", "FormatError": "FORMERR", "ServerFailure": "SERVFAIL", "NotExistentDomain": "NXDOMAIN",
	"NotImplemented": "NOTIMP", "Refused": "REFUSED",
}

func dnsResult(r dnsReply) *DNSResult {
	out := &DNSResult{Code: cmp.Or(dnsCodes[r.ResponseCode], r.ResponseCode), Answers: []Answer{}}
	left := maxResultTextLength
	for _, a := range r.Answers {
		if left <= len(a.DomainName) {
			break
		}
		value := clip(a.Value, left-len(a.DomainName))
		left -= len(a.DomainName) + len(value)
		out.Answers = append(out.Answers, Answer{strings.TrimSuffix(a.DomainName, "."), a.RecordType, a.TTL, value})
	}
	return out
}

// clip shortens s to at most n bytes, and copies it so that the rest is not kept in memory.
func clip(s string, n int) string {
	if len(s) <= n {
		return strings.Clone(s)
	}
	n = max(n-len("…"), 0)
	for n > 0 && !utf8.RuneStart(s[n]) {
		n--
	}
	return s[:n] + "…"
}

func (r Result) size() (n int64) {
	n = 256
	if r.HTTP != nil {
		for _, h := range r.HTTP.Headers {
			n += int64(len(h.Name) + len(h.Value) + 32)
		}
	}
	if r.DNS != nil {
		for _, a := range r.DNS.Answers {
			n += int64(len(a.Name) + len(a.Value) + 64)
		}
	}
	return n
}

func cidrs(list []netip.Prefix) []string {
	out := make([]string, len(list))
	for i, p := range list {
		out[i] = p.String()
	}
	return out
}
