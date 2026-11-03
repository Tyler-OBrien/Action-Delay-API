// driver sends identical requests to the C# and Go workers over NATS and compares the answers.
package main

import (
	"io"
	"net/http"

	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"math"
	"os"
	"sort"
	"strings"
	"time"

	"github.com/klauspost/compress/zstd"
	"github.com/nats-io/nats.go"
)

// natsCodec speaks Core's wire format when compression is on: zstd with the shared dictionary,
// flagged by a Comp header in both directions.
type natsCodec struct {
	enc *zstd.Encoder
	dec *zstd.Decoder
}

func newCodec(dictPath string) (*natsCodec, error) {
	dict, err := os.ReadFile(dictPath)
	if err != nil {
		return nil, err
	}
	enc, err := zstd.NewWriter(nil, zstd.WithEncoderDict(dict))
	if err != nil {
		return nil, err
	}
	dec, err := zstd.NewReader(nil, zstd.WithDecoderDicts(dict))
	if err != nil {
		return nil, err
	}
	return &natsCodec{enc: enc, dec: dec}, nil
}

func request(nc *nats.Conn, codec *natsCodec, subject string, payload []byte) ([]byte, error) {
	msg := nats.NewMsg(subject)
	msg.Data = payload
	if codec != nil {
		msg.Data = codec.enc.EncodeAll(payload, nil)
		msg.Header = nats.Header{}
		msg.Header.Set("Comp", "1")
	}
	reply, err := nc.RequestMsg(msg, 35*time.Second)
	if err != nil {
		return nil, err
	}
	if reply.Header.Get("Comp") == "" {
		if codec != nil {
			return nil, fmt.Errorf("compressed request got an uncompressed reply")
		}
		return reply.Data, nil
	}
	if codec == nil {
		return nil, fmt.Errorf("uncompressed request got a compressed reply")
	}
	return codec.dec.DecodeAll(reply.Data, nil)
}

type worker struct{ name, loc string }

var workers = []worker{{"net", "NETE"}, {"go", "GOE"}}

type tc struct {
	name   string
	kind   string // HTTP, DNS, PING
	runs   int
	req    func(w worker, run int) map[string]any
	fields []string // must be equal between workers (first run)
	keys   bool     // compare response header name sets
	keysCI bool     // HTTP/1.1: compare names case-insensitively, note exact-case differences
	timing string   // field holding the latency to compare, "" for none
	report string   // field whose per-run values are listed for each worker
	expect func(r map[string]any, rtt time.Duration) string
}

const local = "http://172.30.0.80:8080"
const localTLS = "https://172.30.0.80:8443"
const fakeDNS = "172.30.0.53"

func get(url string, extra ...any) func(worker, int) map[string]any {
	return func(worker, int) map[string]any {
		m := map[string]any{"URL": url}
		for i := 0; i+1 < len(extra); i += 2 {
			m[extra[i].(string)] = extra[i+1]
		}
		return m
	}
}

func num(r map[string]any, k string) float64 {
	if v, ok := r[k].(float64); ok {
		return v
	}
	return -1
}

func str(r map[string]any, k string) string {
	if v, ok := r[k]; ok && v != nil {
		if b, isBool := v.(bool); isBool && !b {
			return ""
		}
		return fmt.Sprint(v)
	}
	return ""
}

func header(r map[string]any, name string) (string, bool) {
	h, _ := r["Headers"].(map[string]any)
	v, ok := h[name]
	return fmt.Sprint(v), ok
}

func all(checks ...func(map[string]any, time.Duration) string) func(map[string]any, time.Duration) string {
	return func(r map[string]any, rtt time.Duration) string {
		var bad []string
		for _, c := range checks {
			if s := c(r, rtt); s != "" {
				bad = append(bad, s)
			}
		}
		return strings.Join(bad, "; ")
	}
}

func is(k string, want any) func(map[string]any, time.Duration) string {
	return func(r map[string]any, _ time.Duration) string {
		w := fmt.Sprint(want)
		if w == "false" {
			w = ""
		}
		if got := str(r, k); got != w {
			return fmt.Sprintf("%s=%q want %q", k, got, fmt.Sprint(want))
		}
		return ""
	}
}

func between(k string, lo, hi float64) func(map[string]any, time.Duration) string {
	return func(r map[string]any, _ time.Duration) string {
		if v := num(r, k); v < lo || v > hi {
			return fmt.Sprintf("%s=%.1f want %.0f-%.0f", k, v, lo, hi)
		}
		return ""
	}
}

func hasHeader(name string, want string) func(map[string]any, time.Duration) string {
	return func(r map[string]any, _ time.Duration) string {
		v, ok := header(r, name)
		if !ok {
			return fmt.Sprintf("header %q missing", name)
		}
		if want != "" && v != want {
			return fmt.Sprintf("header %q=%q want %q", name, v, want)
		}
		return ""
	}
}

// hasHeaderCI ignores name casing: over HTTP/1.1 the C# worker keeps the server's casing,
// which Go's client cannot see.
func hasHeaderCI(name string, want string) func(map[string]any, time.Duration) string {
	return func(r map[string]any, _ time.Duration) string {
		h, _ := r["Headers"].(map[string]any)
		for k, v := range h {
			if strings.EqualFold(k, name) {
				if want != "" && fmt.Sprint(v) != want {
					return fmt.Sprintf("header %q=%q want %q", k, v, want)
				}
				return ""
			}
		}
		return fmt.Sprintf("header %q missing", name)
	}
}

func noHeader(name string) func(map[string]any, time.Duration) string {
	return func(r map[string]any, _ time.Duration) string {
		h, _ := r["Headers"].(map[string]any)
		for k := range h {
			if strings.EqualFold(k, name) {
				return fmt.Sprintf("header %q present", k)
			}
		}
		return ""
	}
}

func rttBelow(d time.Duration) func(map[string]any, time.Duration) string {
	return func(_ map[string]any, rtt time.Duration) string {
		if rtt > d {
			return fmt.Sprintf("took %v want < %v", rtt.Round(time.Millisecond), d)
		}
		return ""
	}
}

func binarySha(n int) string {
	b := make([]byte, n)
	for i := range b {
		b[i] = byte(i*7 + 3)
	}
	s := sha256.Sum256(b)
	return strings.ToUpper(hex.EncodeToString(s[:]))
}

// freshConn tracks /tlsinfo answers per worker: with keepalive off every request must arrive on a
// new client port; it also counts TLS resumptions, which a "fresh session" would not have.
func freshConn() func(map[string]any, time.Duration) string {
	seen := map[string]bool{}
	return func(r map[string]any, _ time.Duration) string {
		body := str(r, "Body")
		addr := strings.Fields(body)
		if len(addr) == 0 {
			return "no body"
		}
		if seen[addr[0]] {
			return "connection reused: " + addr[0]
		}
		if strings.Contains(body, "resumed=true") {
			return "TLS session resumed: " + addr[0]
		}
		seen[addr[0]] = true
		return ""
	}
}

// traceFamily checks which address family reached Cloudflare, from /cdn-cgi/trace's ip= line.
func traceFamily(want string) func(map[string]any, time.Duration) string {
	return func(r map[string]any, _ time.Duration) string {
		for _, line := range strings.Split(str(r, "Body"), "\n") {
			if ip, ok := strings.CutPrefix(line, "ip="); ok {
				got := "ipv4"
				if strings.Contains(ip, ":") {
					got = "ipv6"
				}
				if got != want {
					return fmt.Sprintf("reached Cloudflare over %s (%s), want %s", got, ip, want)
				}
				return ""
			}
		}
		return "no ip= in trace body"
	}
}

var restBase = map[string]string{"net": "http://127.0.0.1:17843", "go": "http://127.0.0.1:27843"}

// rest is a REST endpoint request (kind "REST"): path plus Action-Delay-Proxy-* headers.
func rest(path string, headers ...string) func(worker, int) map[string]any {
	return func(worker, int) map[string]any {
		h := map[string]string{"Action-Delay-Proxy-Secret": "e2e"}
		for i := 0; i+1 < len(headers); i += 2 {
			h[headers[i]] = headers[i+1]
		}
		return map[string]any{"path": path, "headers": h}
	}
}

func doREST(w worker, req map[string]any) ([]byte, error) {
	hreq, _ := http.NewRequest("POST", restBase[w.name]+req["path"].(string), nil)
	for k, v := range req["headers"].(map[string]string) {
		hreq.Header.Set(k, v)
	}
	resp, err := (&http.Client{Timeout: 35 * time.Second}).Do(hreq)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	return io.ReadAll(resp.Body)
}

func headerNames(names ...string) func(map[string]any, time.Duration) string {
	return func(r map[string]any, _ time.Duration) string {
		got := lowerAll(headerKeys(r))
		want := lowerAll(names)
		sort.Strings(want)
		if strings.Join(got, ",") != strings.Join(want, ",") {
			return fmt.Sprintf("headers %v want %v", got, want)
		}
		return ""
	}
}

func cases() []tc {
	httpCore := []string{"StatusCode", "WasSuccess", "ProxyFailure", "FailureKind"}
	dnsCore := []string{"ResponseCode", "ProxyFailure", "FailureKind", "Answers"}
	return []tc{
		{name: "http-ok", kind: "HTTP", runs: 1, req: get(local + "/ok"), fields: append(httpCore, "Body"), keys: true,
			expect: all(is("StatusCode", 200), is("Body", "ok"))},
		{name: "http-headers-casing", kind: "HTTP", runs: 1, req: get(local + "/headers"), fields: httpCore, keysCI: true,
			expect: all(hasHeader("colo", "TEST"), hasHeader("ETag", ""), hasHeader("Cache-Control", ""))},
		{name: "http-delay-200ms", kind: "HTTP", runs: 7, req: get(local + "/delay?ms=200"), fields: httpCore, timing: "ResponseTimeMs",
			expect: between("ResponseTimeMs", 200, 260)},
		{name: "http-slow-body-200ms", kind: "HTTP", runs: 5, req: get(local + "/slowbody?ms=200"), fields: append(httpCore, "Body"), timing: "ResponseTimeMs",
			expect: all(is("Body", "head-tail"), between("ResponseTimeMs", 200, 260))},
		{name: "http-flaky-then-ok (last attempt timed)", kind: "HTTP", runs: 3,
			req: func(w worker, run int) map[string]any {
				return map[string]any{"URL": fmt.Sprintf("%s/flaky?key=%s-%d-%d&fails=2&ms=100", local, w.name, run, time.Now().UnixNano())}
			},
			fields: append(httpCore, "Body"), timing: "ResponseTimeMs",
			expect: all(is("StatusCode", 200), is("Body", "recovered"), between("ResponseTimeMs", 100, 160))},
		{name: "http-persistent-503", kind: "HTTP", runs: 1, req: get(local+"/status?code=503", "RetriesCount", 2), fields: append(httpCore, "Body"),
			expect: all(is("StatusCode", 503), is("Body", "status body"))},
		{name: "http-404", kind: "HTTP", runs: 1, req: get(local + "/status?code=404"), fields: append(httpCore, "Body"),
			expect: is("StatusCode", 404)},
		{name: "http-timeout", kind: "HTTP", runs: 1, req: get(local+"/delay?ms=3000", "TimeoutMs", 500), fields: append(httpCore, "Info"),
			expect: all(is("StatusCode", 504), is("FailureKind", "timeout"), rttBelow(800*time.Millisecond))},
		{name: "http-deadline-spans-retries", kind: "HTTP", runs: 1, req: get(local+"/status?code=503&delay=400", "TimeoutMs", 1000, "RetriesCount", 3), fields: httpCore,
			expect: all(is("StatusCode", 504), is("FailureKind", "timeout"), rttBelow(1300*time.Millisecond))},
		{name: "http-11mb-discarded", kind: "HTTP", runs: 1, req: get(local+"/big?mb=11", "ReturnBody", false), fields: httpCore,
			expect: is("StatusCode", 200)},
		{name: "http-11mb-returned", kind: "HTTP", runs: 1, req: get(local + "/big?mb=11"), fields: append(httpCore, "Info"),
			expect: all(is("StatusCode", 502), is("FailureKind", "body_too_large"))},
		{name: "http-gzip", kind: "HTTP", runs: 1, req: get(local + "/gzip"), fields: append(httpCore, "Body"), keys: true,
			expect: all(is("Body", "hello gzip"), noHeader("Content-Encoding"), hasHeader("x-adp-original-content-encoding", "gzip"), hasHeader("x-adp-original-content-length", ""))},
		{name: "http-redirect", kind: "HTTP", runs: 1, req: get(local + "/redirect"), fields: httpCore, keys: true,
			expect: all(is("StatusCode", 302), hasHeader("Location", "/ok"))},
		{name: "http-conn-refused", kind: "HTTP", runs: 1, req: get("http://172.30.0.80:9/", "RetriesCount", 1), fields: httpCore,
			expect: all(is("StatusCode", 502), is("FailureKind", "connect"))},
		{name: "http-binary-sha-with-body", kind: "HTTP", runs: 1, req: get(local+"/binary?n=4096", "ReturnBodySha256", true), fields: append(httpCore, "BodySha256"),
			expect: is("BodySha256", binarySha(4096))},
		{name: "http-binary-sha-no-body", kind: "HTTP", runs: 1, req: get(local+"/binary?n=4096", "ReturnBodySha256", true, "ReturnBody", false), fields: append(httpCore, "BodySha256"),
			expect: is("BodySha256", binarySha(4096))},
		{name: "http-post-random-seed", kind: "HTTP", runs: 1, req: get(local+"/echo", "Method", 1, "RandomBytesBody", 1000, "RandomSeed", 42), fields: append(httpCore, "Body")},
		{name: "http-request-headers", kind: "HTTP", runs: 1, req: get(local + "/echo"), fields: httpCore,
			expect: all(hasHeaderCI("x-req-accept-encoding", "gzip, br, zstd"), hasHeaderCI("x-req-connection", "close"))},

		{name: "tls-h2 default protocol", kind: "HTTP", runs: 1, req: get(localTLS + "/proto"), fields: append(httpCore, "Body"), keys: true,
			expect: is("Body", "HTTP/2.0")},
		{name: "tls-h2 reuse protocol", kind: "HTTP", runs: 1, req: get(localTLS+"/proto", "EnableConnectionReuse", true), fields: append(httpCore, "Body"),
			expect: is("Body", "HTTP/2.0")},
		{name: "tls HttpType=1 protocol", kind: "HTTP", runs: 1, req: get(localTLS+"/proto", "HttpType", 1), fields: append(httpCore, "Body"),
			expect: is("Body", "HTTP/1.1")},
		{name: "tls HttpType=1 reuse protocol", kind: "HTTP", runs: 1, req: get(localTLS+"/proto", "HttpType", 1, "EnableConnectionReuse", true), fields: append(httpCore, "Body"),
			expect: is("Body", "HTTP/1.1")},
		{name: "tls HttpType=3 protocol", kind: "HTTP", runs: 1, req: get(localTLS+"/proto", "HttpType", 3), fields: append(httpCore, "Body"),
			expect: is("Body", "HTTP/3.0")},
		{name: "tls HttpType=3 reuse protocol", kind: "HTTP", runs: 1, req: get(localTLS+"/proto", "HttpType", 3, "EnableConnectionReuse", true), fields: append(httpCore, "Body"),
			expect: is("Body", "HTTP/3.0")},
		{name: "tls-h3 delay 200ms (new conn)", kind: "HTTP", runs: 7, req: get(localTLS+"/delay?ms=200", "HttpType", 3), fields: httpCore, timing: "ResponseTimeMs",
			expect: between("ResponseTimeMs", 200, 260)},
		{name: "tls-h3 5MB discarded (new conn)", kind: "HTTP", runs: 6, req: get(localTLS+"/big?mb=5", "ReturnBody", false, "HttpType", 3), fields: httpCore, timing: "ResponseTimeMs"},
		{name: "tls-h2 delay 200ms (new conn)", kind: "HTTP", runs: 7, req: get(localTLS + "/delay?ms=200"), fields: httpCore, timing: "ResponseTimeMs",
			expect: between("ResponseTimeMs", 200, 260)},
		{name: "tls-h2 tiny (new conn)", kind: "HTTP", runs: 20, req: get(localTLS + "/ok"), fields: httpCore, timing: "ResponseTimeMs"},
		{name: "tls-h2 tiny (reuse)", kind: "HTTP", runs: 20, req: get(localTLS+"/ok", "EnableConnectionReuse", true), fields: httpCore, timing: "ResponseTimeMs"},
		{name: "tls-h2 5MB discarded (new conn)", kind: "HTTP", runs: 6, req: get(localTLS+"/big?mb=5", "ReturnBody", false), fields: httpCore, timing: "ResponseTimeMs"},
		{name: "tls-h2 5MB discarded (reuse)", kind: "HTTP", runs: 10, req: get(localTLS+"/big?mb=5", "ReturnBody", false, "EnableConnectionReuse", true), fields: httpCore, timing: "ResponseTimeMs"},
		{name: "h1 tiny (reuse)", kind: "HTTP", runs: 20, req: get(local+"/ok", "EnableConnectionReuse", true), fields: httpCore, timing: "ResponseTimeMs"},

		{name: "real-delay.chaika.me", kind: "HTTP", runs: 15, req: get("https://delay.chaika.me/", "ReturnBody", false), fields: httpCore, keys: true, timing: "ResponseTimeMs",
			expect: all(is("StatusCode", 200), hasHeader("colo", ""))},
		{name: "real-delay via slow DNS (+250ms, excluded)", kind: "HTTP", runs: 10, req: get("https://delay.chaika.me/", "ReturnBody", false, "CustomDNSServerOverride", fakeDNS), fields: httpCore, timing: "ResponseTimeMs",
			expect: is("StatusCode", 200)},
		{name: "real-delay reuse", kind: "HTTP", runs: 10, req: get("https://delay.chaika.me/", "ReturnBody", false, "EnableConnectionReuse", true), fields: httpCore, timing: "ResponseTimeMs",
			expect: is("StatusCode", 200)},
		{name: "real-delay HTTP/1.1", kind: "HTTP", runs: 5, req: get("https://delay.chaika.me/", "ReturnBody", false, "HttpType", 1), fields: httpCore, keysCI: true, timing: "ResponseTimeMs",
			expect: is("StatusCode", 200)},
		{name: "tls fresh conn per request (keepalive off)", kind: "HTTP", runs: 8, req: get(localTLS + "/tlsinfo"), fields: httpCore,
			expect: freshConn(), report: "Body"},
		{name: "real-cf delay.cloudflare (new conn)", kind: "HTTP", runs: 15, req: get("https://delay.cloudflare.chaika.me/", "ReturnBody", false), fields: httpCore, keys: true, timing: "ResponseTimeMs",
			expect: is("StatusCode", 302)},
		{name: "real-cf delay.cloudflare (reuse)", kind: "HTTP", runs: 10, req: get("https://delay.cloudflare.chaika.me/", "ReturnBody", false, "EnableConnectionReuse", true), fields: httpCore, timing: "ResponseTimeMs",
			expect: is("StatusCode", 302)},
		{name: "real-cf tylerobrien.dev (new conn)", kind: "HTTP", runs: 15, req: get("https://tylerobrien.dev/", "ReturnBody", false), fields: httpCore, keys: true, timing: "ResponseTimeMs",
			expect: is("StatusCode", 200)},
		{name: "real-cf tylerobrien.dev (reuse)", kind: "HTTP", runs: 10, req: get("https://tylerobrien.dev/", "ReturnBody", false, "EnableConnectionReuse", true), fields: httpCore, timing: "ResponseTimeMs",
			expect: is("StatusCode", 200)},
		{name: "real-cf tylerobrien.dev HTTP/1.1", kind: "HTTP", runs: 6, req: get("https://tylerobrien.dev/", "ReturnBody", false, "HttpType", 1), fields: httpCore, keysCI: true, timing: "ResponseTimeMs",
			expect: is("StatusCode", 200)},
		// Real-site HTTP/3 over IPv4: Docker Desktop drops IPv6 UDP, and HTTP/3 is kept simple
		// (no fallback between address families).
		{name: "real-delay.chaika.me HTTP/3 (new conn)", kind: "HTTP", runs: 10, req: get("https://delay.chaika.me/", "ReturnBody", false, "HttpType", 3, "NetType", 1), fields: httpCore, timing: "ResponseTimeMs",
			expect: is("StatusCode", 200)},
		{name: "real-delay.chaika.me HTTP/3 (reuse)", kind: "HTTP", runs: 10, req: get("https://delay.chaika.me/", "ReturnBody", false, "HttpType", 3, "NetType", 1, "EnableConnectionReuse", true), fields: httpCore, timing: "ResponseTimeMs",
			expect: is("StatusCode", 200)},
		{name: "nettype Either prefers IPv6", kind: "HTTP", runs: 1, req: get("https://delay.chaika.me/cdn-cgi/trace"), fields: httpCore,
			expect: traceFamily("ipv6")},
		{name: "nettype IPv4", kind: "HTTP", runs: 1, req: get("https://delay.chaika.me/cdn-cgi/trace", "NetType", 1), fields: httpCore,
			expect: traceFamily("ipv4")},
		{name: "nettype IPv6", kind: "HTTP", runs: 1, req: get("https://delay.chaika.me/cdn-cgi/trace", "NetType", 2), fields: httpCore,
			expect: traceFamily("ipv6")},
		{name: "nettype IPv4 reuse", kind: "HTTP", runs: 2, req: get("https://delay.chaika.me/cdn-cgi/trace", "NetType", 1, "EnableConnectionReuse", true), fields: httpCore,
			expect: traceFamily("ipv4")},
		{name: "nettype IPv6 reuse", kind: "HTTP", runs: 2, req: get("https://delay.chaika.me/cdn-cgi/trace", "NetType", 2, "EnableConnectionReuse", true), fields: httpCore,
			expect: traceFamily("ipv6")},
		{name: "nettype IPv6 timing (new conn)", kind: "HTTP", runs: 10, req: get("https://delay.chaika.me/", "ReturnBody", false, "NetType", 2), fields: httpCore, timing: "ResponseTimeMs",
			expect: is("StatusCode", 200)},
		{name: "nettype IPv4 timing (new conn)", kind: "HTTP", runs: 10, req: get("https://delay.chaika.me/", "ReturnBody", false, "NetType", 1), fields: httpCore, timing: "ResponseTimeMs",
			expect: is("StatusCode", 200)},
		{name: "err expired cert", kind: "HTTP", runs: 1, req: get("https://expired.badssl.com/", "RetriesCount", 0), fields: httpCore, expect: is("FailureKind", "tls")},
		{name: "err self-signed cert", kind: "HTTP", runs: 1, req: get("https://self-signed.badssl.com/", "RetriesCount", 0), fields: httpCore, expect: is("FailureKind", "tls")},
		{name: "err wrong host cert", kind: "HTTP", runs: 1, req: get("https://wrong.host.badssl.com/", "RetriesCount", 0), fields: httpCore, expect: is("FailureKind", "tls")},
		{name: "err untrusted root", kind: "HTTP", runs: 1, req: get("https://untrusted-root.badssl.com/", "RetriesCount", 0), fields: httpCore, expect: is("FailureKind", "tls")},
		{name: "err reset mid-body", kind: "HTTP", runs: 1, req: get(local+"/reset", "RetriesCount", 0), fields: httpCore, expect: is("StatusCode", 502)},
		{name: "err unresolvable host", kind: "HTTP", runs: 1, req: get("https://does-not-exist.chaika.me/", "RetriesCount", 0), fields: httpCore, expect: is("FailureKind", "dns")},
		{name: "err unroutable address", kind: "HTTP", runs: 1, req: get("http://10.255.255.1:81/", "RetriesCount", 0, "TimeoutMs", 1000), fields: httpCore,
			expect: all(is("FailureKind", "timeout"), rttBelow(1500*time.Millisecond))},

		{name: "opt DNSResolveOverride", kind: "HTTP", runs: 1, req: get("https://tylerobrien.dev/", "ReturnBody", false, "DNSResolveOverride", "delay.chaika.me"), fields: httpCore,
			expect: is("StatusCode", 200)},
		{name: "opt ResponseHeaders filter", kind: "HTTP", runs: 1, req: get("https://delay.chaika.me/", "ReturnBody", false, "ResponseHeaders", []string{"colo", "content-type"}), fields: httpCore, keys: true,
			expect: headerNames("colo", "Content-Type")},
		{name: "opt NoResponseHeaders", kind: "HTTP", runs: 1, req: get("https://delay.chaika.me/", "ReturnBody", false, "NoResponseHeaders", true), fields: httpCore, keys: true,
			expect: headerNames()},
		{name: "opt all headers on non-success", kind: "HTTP", runs: 1, req: get(local+"/status?code=404", "ResponseHeaders", []string{"date"}, "AlwaysAllResponseHeadersOnNonSuccessStatusCode", true), fields: httpCore, keysCI: true,
			expect: hasHeaderCI("content-type", "")},
		{name: "opt filter kept on success", kind: "HTTP", runs: 1, req: get(local+"/ok", "ResponseHeaders", []string{"date"}, "AlwaysAllResponseHeadersOnNonSuccessStatusCode", true), fields: httpCore, keysCI: true,
			expect: headerNames("Date")},

		{name: "rest /http", kind: "REST", runs: 1, req: rest("/http", "Action-Delay-Proxy-URL", local+"/echo", "Action-Delay-Proxy-Header-X-Test", "abc"), fields: append(httpCore, "Body"),
			expect: is("StatusCode", 200)},
		{name: "rest /http bad secret", kind: "REST", runs: 1, req: func(worker, int) map[string]any {
			return map[string]any{"path": "/http", "headers": map[string]string{"Action-Delay-Proxy-Secret": "wrong", "Action-Delay-Proxy-URL": local + "/ok"}}
		}, fields: append(httpCore, "Info"), expect: is("ProxyFailure", true)},
		{name: "rest /DNS", kind: "REST", runs: 1, req: rest("/DNS", "Action-Delay-Proxy-QueryName", "ok.test", "Action-Delay-Proxy-QueryType", "A", "Action-Delay-Proxy-DnsServer", fakeDNS), fields: dnsCore,
			expect: is("ResponseCode", "NoError")},
		{name: "rest /DNS missing type", kind: "REST", runs: 1, req: rest("/DNS", "Action-Delay-Proxy-QueryName", "ok.test", "Action-Delay-Proxy-DnsServer", fakeDNS), fields: append(dnsCore, "Info", "QueryName", "QueryType")},
		{name: "rest /ICMP", kind: "REST", runs: 1, req: rest("/ICMP", "Action-Delay-Proxy-HostName", "1.1.1.1", "Action-Delay-Proxy-PingCount", "2"), fields: []string{"WasSuccess", "ProxyFailure", "FailureKind"},
			expect: is("WasSuccess", true)},
		{name: "real-bunny", kind: "HTTP", runs: 10, req: get("https://adp-healthcheck.b-cdn.net/", "ReturnBody", false), fields: httpCore, keys: true, timing: "ResponseTimeMs",
			expect: is("StatusCode", 200)},
		{name: "real-ip-literal", kind: "HTTP", runs: 1, req: get("http://1.1.1.1/", "ReturnBody", false), fields: httpCore},

		{name: "dns-ok", kind: "DNS", runs: 1, req: dnsReq("ok.test", "A", nil), fields: dnsCore, expect: is("ResponseCode", "NoError")},
		{name: "dns-nxdomain", kind: "DNS", runs: 1, req: dnsReq("nx.test", "A", nil), fields: dnsCore, expect: is("ResponseCode", "NotExistentDomain")},
		{name: "dns-servfail", kind: "DNS", runs: 1, req: dnsReq("servfail.test", "A", nil), fields: dnsCore, expect: is("ResponseCode", "ServerFailure")},
		{name: "dns-flaky-then-ok", kind: "DNS", runs: 1, req: dnsReq("flaky.test", "A", nil), fields: dnsCore, expect: is("ResponseCode", "NoError")},
		{name: "dns-slow-300ms", kind: "DNS", runs: 5, req: dnsReq("slow.test", "A", nil), fields: dnsCore, timing: "ResponseTimeMs",
			expect: between("ResponseTimeMs", 300, 360)},
		{name: "dns-truncated-tcp-fallback", kind: "DNS", runs: 1, req: dnsReq("big.test", "A", nil), fields: dnsCore, expect: is("ResponseCode", "NoError")},
		{name: "dns-timeout", kind: "DNS", runs: 1, req: dnsReq("timeout.test", "A", 500), fields: append(dnsCore, "Info"),
			expect: all(is("FailureKind", "timeout"), rttBelow(800*time.Millisecond))},
		{name: "dns-invalid-type", kind: "DNS", runs: 1, req: dnsReq("ok.test", "NOTATYPE", nil), fields: append(dnsCore, "Info"), expect: is("ResponseCode", "Refused")},
		{name: "dns-real via 1.1.1.1", kind: "DNS", runs: 5, req: func(worker, int) map[string]any {
			return map[string]any{"QueryName": "delay.chaika.me", "QueryType": "AAAA", "DnsServer": "1.1.1.1"}
		}, fields: []string{"ResponseCode", "ProxyFailure", "FailureKind"}, timing: "ResponseTimeMs", expect: is("ResponseCode", "NoError")},
		{name: "dns-server-by-hostname", kind: "DNS", runs: 1, req: func(worker, int) map[string]any {
			return map[string]any{"QueryName": "chaika.me", "QueryType": "NS", "DnsServer": "one.one.one.one"}
		}, fields: []string{"ResponseCode", "ProxyFailure", "FailureKind"}, expect: is("ResponseCode", "NoError")},

		// No IPv6-resolver DNS cases: Docker Desktop's IPv6 NAT drops UDP (TCP works), so both
		// workers time out there for reasons outside them.
		{name: "ping IPv6 literal x3", kind: "PING", runs: 3, req: func(worker, int) map[string]any {
			return map[string]any{"Hostname": "2606:4700:4700::1111", "PingCount": 3, "TimeoutMs": 3000}
		}, fields: []string{"WasSuccess", "ProxyFailure", "FailureKind"}, timing: "ResponseTimeMsAvg", expect: is("WasSuccess", true)},
		{name: "ping hostname NetType IPv6 x3", kind: "PING", runs: 3, req: func(worker, int) map[string]any {
			return map[string]any{"Hostname": "one.one.one.one", "NetType": 2, "PingCount": 3, "TimeoutMs": 3000}
		}, fields: []string{"WasSuccess", "ProxyFailure", "FailureKind"}, timing: "ResponseTimeMsAvg", expect: is("WasSuccess", true)},
		{name: "ping hostname NetType IPv4 x3", kind: "PING", runs: 3, req: func(worker, int) map[string]any {
			return map[string]any{"Hostname": "one.one.one.one", "NetType": 1, "PingCount": 3, "TimeoutMs": 3000}
		}, fields: []string{"WasSuccess", "ProxyFailure", "FailureKind"}, timing: "ResponseTimeMsAvg", expect: is("WasSuccess", true)},
		{name: "ping-1.1.1.1 x3", kind: "PING", runs: 5, req: func(worker, int) map[string]any {
			return map[string]any{"Hostname": "1.1.1.1", "PingCount": 3, "TimeoutMs": 3000}
		}, fields: []string{"WasSuccess", "ProxyFailure", "FailureKind"}, timing: "ResponseTimeMsAvg", expect: is("WasSuccess", true)},
		{name: "ping-unroutable", kind: "PING", runs: 1, req: func(worker, int) map[string]any {
			return map[string]any{"Hostname": "192.0.2.1", "PingCount": 2, "TimeoutMs": 1000}
		}, fields: []string{"WasSuccess", "ProxyFailure", "FailureKind", "Info"},
			expect: all(is("WasSuccess", false), is("FailureKind", "timeout"), rttBelow(1500*time.Millisecond))},
		{name: "ping-nxdomain", kind: "PING", runs: 1, req: func(worker, int) map[string]any {
			return map[string]any{"Hostname": "nx.test", "CustomDNSServerOverride": fakeDNS, "TimeoutMs": 2000}
		}, fields: []string{"WasSuccess", "ProxyFailure", "FailureKind"}, expect: is("FailureKind", "dns")},
	}
}

func dnsReq(name, qtype string, timeout any) func(worker, int) map[string]any {
	return func(worker, int) map[string]any {
		m := map[string]any{"QueryName": name, "QueryType": qtype, "DnsServer": fakeDNS}
		if timeout != nil {
			m["TimeoutMs"] = timeout
		}
		return m
	}
}

func median(v []float64) float64 {
	if len(v) == 0 {
		return math.NaN()
	}
	s := append([]float64(nil), v...)
	sort.Float64s(s)
	if len(s)%2 == 1 {
		return s[len(s)/2]
	}
	return (s[len(s)/2-1] + s[len(s)/2]) / 2
}

func headerKeys(r map[string]any) []string {
	h, _ := r["Headers"].(map[string]any)
	var k []string
	for name := range h {
		k = append(k, name)
	}
	sort.Strings(k)
	return k
}

func lowerAll(s []string) []string {
	out := make([]string, len(s))
	for i, x := range s {
		out[i] = strings.ToLower(x)
	}
	sort.Strings(out)
	return out
}

// pascalKeys renames JSON field names to the NATS (PascalCase) form, recursively: the C# REST
// endpoints answer in camelCase, which Core reads case-insensitively. Header maps keep their names.
func pascalKeys(v any) any {
	switch x := v.(type) {
	case map[string]any:
		out := make(map[string]any, len(x))
		for k, val := range x {
			if strings.EqualFold(k, "Headers") {
				out["Headers"] = val
				continue
			}
			name := k
			if known, ok := map[string]string{"ttl": "TTL", "nsid": "NSID", "url": "URL", "responseutc": "ResponseUTC", "bodysha256": "BodySha256"}[strings.ToLower(k)]; ok {
				name = known
			} else if k != "" {
				name = strings.ToUpper(k[:1]) + k[1:]
			}
			out[name] = pascalKeys(val)
		}
		return out
	case []any:
		for i := range x {
			x[i] = pascalKeys(x[i])
		}
		return x
	}
	return v
}

func diffKeys(a, b []string) (onlyA, onlyB []string) {
	in := func(s []string, x string) bool {
		for _, y := range s {
			if y == x {
				return true
			}
		}
		return false
	}
	for _, x := range a {
		if !in(b, x) {
			onlyA = append(onlyA, x)
		}
	}
	for _, x := range b {
		if !in(a, x) {
			onlyB = append(onlyB, x)
		}
	}
	return
}

// jsonOf renders a field for comparison; absent, null, false, "" and 0 all compare equal.
func jsonOf(v any) string {
	switch x := v.(type) {
	case nil:
		return ""
	case bool:
		if !x {
			return ""
		}
	case string:
		if x == "" {
			return ""
		}
	case float64:
		if x == 0 {
			return ""
		}
	}
	b, _ := json.Marshal(v)
	return string(b)
}

func main() {
	natsURL := flag.String("nats", "nats://127.0.0.1:4222", "NATS URL")
	only := flag.String("only", "", "run cases whose name contains this")
	dump := flag.Bool("dump", false, "print each response")
	comp := flag.String("comp", "", "zstd dictionary path: send requests compressed like Core")
	flag.Parse()

	nc, err := nats.Connect(*natsURL)
	if err != nil {
		fmt.Println("connect:", err)
		os.Exit(1)
	}
	defer nc.Close()

	var codec *natsCodec
	if *comp != "" {
		if codec, err = newCodec(*comp); err != nil {
			fmt.Println("codec:", err)
			os.Exit(1)
		}
	}

	failures := 0
	for _, c := range cases() {
		if *only != "" && !strings.Contains(c.name, *only) {
			continue
		}
		first := map[string]map[string]any{}
		lat := map[string][]float64{}
		reported := map[string][]string{}
		var problems, notes []string
		for run := 0; run < c.runs; run++ {
			order := workers
			if run%2 == 1 {
				order = []worker{workers[1], workers[0]}
			}
			for _, w := range order {
				payload, _ := json.Marshal(c.req(w, run))
				start := time.Now()
				var data []byte
				if c.kind == "REST" {
					data, err = doREST(w, c.req(w, run))
				} else {
					data, err = request(nc, codec, c.kind+"-"+w.loc, payload)
				}
				rtt := time.Since(start)
				if err != nil {
					problems = append(problems, fmt.Sprintf("%s: request error %v", w.name, err))
					continue
				}
				var r map[string]any
				if err := json.Unmarshal(data, &r); err != nil {
					problems = append(problems, fmt.Sprintf("%s: bad json %v", w.name, err))
					continue
				}
				if c.kind == "REST" {
					r = pascalKeys(r).(map[string]any)
				}
				if run == 0 {
					first[w.name] = r
				}
				if *dump {
					fmt.Printf("   [%s run %d rtt %v] %s\n", w.name, run, rtt.Round(time.Millisecond), trunc(string(data)))
				}
				if c.timing != "" {
					lat[w.name] = append(lat[w.name], num(r, c.timing))
				}
				if c.report != "" {
					reported[w.name] = append(reported[w.name], str(r, c.report))
				}
				if c.expect != nil {
					if s := c.expect(r, rtt); s != "" {
						problems = append(problems, fmt.Sprintf("%s run %d: %s", w.name, run, s))
					}
				}
			}
		}

		netR, goR := first["net"], first["go"]
		if netR != nil && goR != nil {
			for _, f := range c.fields {
				if a, b := jsonOf(netR[f]), jsonOf(goR[f]); a != b {
					problems = append(problems, fmt.Sprintf("%s differs: net=%s go=%s", f, trunc(a), trunc(b)))
				}
			}
			if c.keys || c.keysCI {
				a, b := diffKeys(headerKeys(netR), headerKeys(goR))
				if c.keysCI {
					la, lb := diffKeys(lowerAll(headerKeys(netR)), lowerAll(headerKeys(goR)))
					if len(la)+len(lb) > 0 {
						problems = append(problems, fmt.Sprintf("header names only in net=%v only in go=%v", la, lb))
					} else if len(a)+len(b) > 0 {
						notes = append(notes, fmt.Sprintf("HTTP/1.1 name casing: net=%v go=%v", a, b))
					}
				} else if len(a)+len(b) > 0 {
					problems = append(problems, fmt.Sprintf("header names only in net=%v only in go=%v", a, b))
				}
			}
		}

		timing := ""
		if c.timing != "" {
			mn, mg := median(lat["net"]), median(lat["go"])
			timing = fmt.Sprintf("  median %s: net=%.1fms go=%.1fms (Δ %+.1fms)", c.timing, mn, mg, mg-mn)
			if d := math.Abs(mg - mn); d > math.Max(15, 0.15*math.Max(mn, mg)) {
				problems = append(problems, fmt.Sprintf("timing gap %.1fms", d))
			}
		}

		status := "PASS"
		if len(problems) > 0 {
			status = "FAIL"
			failures++
		}
		fmt.Printf("%-4s %-42s%s\n", status, c.name, timing)
		for _, p := range problems {
			fmt.Printf("       - %s\n", p)
		}
		for _, n := range notes {
			fmt.Printf("       note: %s\n", n)
		}
		for _, w := range workers {
			if vals := reported[w.name]; len(vals) > 0 {
				fmt.Printf("       %s %s: %s\n", w.name, c.report, strings.Join(vals, " | "))
			}
		}
	}
	fmt.Printf("\n%d case(s) with problems\n", failures)
	if failures > 0 {
		os.Exit(1)
	}
}

func trunc(s string) string {
	if len(s) > 900 {
		return s[:900] + "…"
	}
	return s
}
