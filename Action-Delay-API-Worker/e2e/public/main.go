// public checks the fixed rules for Public probes against a real worker (goworker, location GOE):
// hostile bodies, private and own addresses, ports, and the cap on probes at once. It needs the
// internet for 1.1.1.1 and nip.io names.
//
//	./build.sh && docker compose up -d nats fakedns testsrv goworker && ./bin/public
package main

import (
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/nats-io/nats.go"
)

const (
	target  = "172.30.0.80" // testsrv
	ownIP   = "172.30.0.22" // goworker itself
	bodyCap = 2 << 20
	// What may arrive beyond the cap: the 1 MB in flight when the connection closes (HTTP/2's
	// receive window; TCP's is about the same by then), headers and packet overhead.
	wireAllowance = 1<<20 + 256<<10
)

type reply struct {
	Public                      bool
	StatusCode                  int
	FailureKind, Info, Body     string
	Headers                     map[string]string
	RemoteIP, Protocol, BodyCut string
	BytesRead                   int64
	Sent, Received              int
	WasSuccess                  bool
	ResponseCode                string
	Answers                     []struct{ Value, RecordType string }
	ResponseTimeMsMin           float64
	ResponseTimeMsMax           float64
	Took                        time.Duration `json:"-"`
}

var (
	nc     *nats.Conn
	failed int
)

func ask(subject string, req map[string]any) reply {
	b, _ := json.Marshal(req)
	start := time.Now()
	msg, err := nc.Request(subject, b, 40*time.Second)
	if err != nil {
		return reply{FailureKind: "no reply: " + err.Error()}
	}
	var r reply
	if err := json.Unmarshal(msg.Data, &r); err != nil {
		r.FailureKind = "bad reply: " + err.Error()
	}
	r.Took = time.Since(start)
	return r
}

func get(url string, more ...any) reply {
	req := map[string]any{"URL": url, "Public": true}
	for i := 0; i+1 < len(more); i += 2 {
		req[more[i].(string)] = more[i+1]
	}
	return ask("HTTP-GOE", req)
}

func check(name string, ok bool, r reply) {
	mark := "ok  "
	if !ok || !r.Public {
		mark = "FAIL"
		failed++
	}
	fmt.Printf("%s %-44s %6dms status=%d kind=%q bytes=%d cut=%q %s\n", mark, name, r.Took.Milliseconds(),
		r.StatusCode, r.FailureKind, r.BytesRead, r.BodyCut, r.Info)
}

// received is how many bytes have reached the worker's network interface.
func received() int64 {
	out, err := exec.Command("docker", "exec", "adp-e2e-goworker-1", "cat", "/sys/class/net/eth0/statistics/rx_bytes").Output()
	if err != nil {
		panic(err)
	}
	n, _ := strconv.ParseInt(strings.TrimSpace(string(out)), 10, 64)
	return n
}

func main() {
	var err error
	if nc, err = nats.Connect("nats://127.0.0.1:4222"); err != nil {
		panic(err)
	}
	for deadline := time.Now().Add(20 * time.Second); ; time.Sleep(200 * time.Millisecond) {
		if _, err := nc.Request("PING-GOE", []byte(`{"Public":true}`), time.Second); err == nil {
			break
		} else if time.Now().After(deadline) {
			panic("the worker does not answer: " + err.Error())
		}
	}

	// These take 10 s, so they run beside the rest (two of the four slots, almost no traffic)
	var drips sync.WaitGroup
	dripped := map[string]*reply{"http": {}, "https": {}}
	for scheme, r := range dripped {
		drips.Go(func() { *r = get(scheme+"://"+target+"/endless?key=e&chunk=10&gap=100", "TimeoutMs", 60000) })
	}

	for _, base := range []string{"http://" + target, "https://" + target} {
		scheme := strings.SplitN(base, ":", 2)[0]
		r := get(base + "/ok")
		check(scheme+" small body", r.StatusCode == 200 && r.BytesRead == 2 && r.BodyCut == "" && r.RemoteIP == target, r)
		for name, path := range map[string]string{
			"endless body":                "/endless?key=a",
			"endless, claims 90 GB":       "/endless?key=b&length=99999999999",
			"11 MB body":                  "/big?mb=11",
			"endless, tiny chunks":        "/endless?key=c&chunk=100",
			"endless, claims to be small": "/endless?key=d&length=-5",
		} {
			before := received()
			r := get(base + path)
			time.Sleep(300 * time.Millisecond)
			wire := received() - before
			check(fmt.Sprintf("%s %s (%.2f MB on the wire)", scheme, name, float64(wire)/(1<<20)),
				r.BytesRead == bodyCap && r.BodyCut == "size" && r.Body == "" && wire < bodyCap+wireAllowance, r)
		}
		r = get(base + "/gzipbomb?mb=500")
		check(scheme+" 500 MB gzip bomb stays compressed", r.StatusCode == 200 && r.BytesRead < bodyCap && r.Body == "", r)
		r = get(base + "/bigheaders")
		check(scheme+" 200 KB of headers", r.FailureKind == "protocol", r)
		r = get(base + "/redirect")
		check(scheme+" redirect is not followed", r.StatusCode == 302 && r.Headers["Location"] == "/ok", r)
		r = get(base + "/reset")
		check(scheme+" connection dropped mid-body", r.StatusCode == 200 && r.BytesRead > 0 && r.BodyCut == "error", r)
	}

	for name, url := range map[string]string{
		"own address":                "http://" + ownIP + "/",
		"own metrics port":           "http://" + ownIP + ":9466/metrics",
		"name for own address":       "http://" + ownIP + ".nip.io/",
		"name for loopback":          "http://127.0.0.1.nip.io/",
		"name for 10/8":              "http://10.0.0.5.nip.io/",
		"name for the tailnet":       "http://100.100.100.100.nip.io/",
		"name for cloud metadata":    "http://169.254.169.254.nip.io/",
		"loopback":                   "http://127.0.0.1/",
		"loopback as one number":     "http://2130706433/",
		"loopback, short":            "http://127.1/",
		"loopback, octal":            "http://0177.0.0.1/",
		"zero address":               "http://0.0.0.0/",
		"IPv6 loopback":              "http://[::1]/",
		"mapped loopback":            "http://[::ffff:7f00:1]/",
		"NAT64 of a private address": "http://[64:ff9b::a00:5]/",
		"link-local with a zone":     "http://[fe80::1%25eth0]/",
		"NATS port":                  "http://172.30.0.10:4222/",
		"localhost":                  "http://localhost/",
	} {
		r := get(url)
		check("refuses "+name, r.StatusCode != 200 && (r.FailureKind == "refused" || r.FailureKind == "dns"), r)
	}
	r := get("http://"+target+"/ok", "BlockedTargets", []string{target + "/32"})
	check("refuses a blocked address", r.FailureKind == "refused", r)
	r = get("http://"+target+".nip.io/ok", "BlockedTargets", []string{target + "/32"})
	check("refuses a name for a blocked address", r.FailureKind == "refused", r)

	r = ask("DNS-GOE", map[string]any{"QueryName": "nx-" + strconv.FormatInt(time.Now().UnixNano(), 36) + ".invalid", "QueryType": "A", "DnsServer": "1.1.1.1", "Public": true})
	check("dns NXDOMAIN "+r.ResponseCode, r.ResponseCode == "NotExistentDomain", r)
	r = ask("DNS-GOE", map[string]any{"QueryName": "cloudflare.com", "QueryType": "MX", "DnsServer": "1.1.1.1", "Public": true})
	check(fmt.Sprintf("dns MX %v", len(r.Answers)), len(r.Answers) > 0, r)
	r = ask("DNS-GOE", map[string]any{"QueryName": "cloudflare.com", "QueryType": "A", "DnsServer": "172.30.0.53", "Public": true})
	check("dns refuses another server", r.FailureKind == "refused", r)

	r = ask("PING-GOE", map[string]any{"Hostname": target, "PingCount": 500, "Public": true})
	check(fmt.Sprintf("ping, 500 asked, %d sent, %d back", r.Sent, r.Received), r.Sent == 10 && r.Received == 10 && r.ResponseTimeMsMax >= r.ResponseTimeMsMin, r)
	r = ask("PING-GOE", map[string]any{"Hostname": "127.0.0.1.nip.io", "Public": true})
	check("ping refuses a name for loopback", !r.WasSuccess, r)
	r = ask("PING-GOE", map[string]any{"Hostname": ownIP, "Public": true})
	check("ping refuses own address", r.FailureKind == "refused", r)

	drips.Wait()
	for scheme, r := range dripped {
		check(scheme+" drip-fed body ends at 10 s", r.StatusCode == 200 && r.BodyCut == "time" && r.Took < 11*time.Second, *r)
	}

	var wg sync.WaitGroup
	var mu sync.Mutex
	kinds := map[string]int{}
	for range 12 {
		wg.Go(func() {
			r := get("http://" + target + "/delay?ms=1500")
			mu.Lock()
			kinds[r.FailureKind]++
			mu.Unlock()
		})
	}
	time.Sleep(500 * time.Millisecond)
	normal := ask("HTTP-GOE", map[string]any{"URL": "http://" + target + "/ok"})
	wg.Wait()
	check(fmt.Sprintf("12 at once: 4 run, 8 busy %v", kinds), kinds[""] == 4 && kinds["busy"] == 8, reply{Public: true})
	check("a normal probe meanwhile, unchanged", normal.StatusCode == 200 && !normal.Public && normal.Body == "ok" && normal.Took < 500*time.Millisecond,
		reply{Public: !normal.Public, StatusCode: normal.StatusCode, Took: normal.Took})

	if failed > 0 {
		fmt.Printf("%d failed\n", failed)
		os.Exit(1)
	}
	fmt.Println("all passed")
}
