// load fires bursts of concurrent requests at one worker at a time and reports the spread of
// ResponseTimeMs, plus a mixed-target ping burst that exposes replies crossing between pings.
package main

import (
	"encoding/json"
	"fmt"
	"math"
	"os"
	"sort"
	"sync"
	"time"

	"github.com/nats-io/nats.go"
)

type result struct {
	tag    string
	status int
	ok     bool
	ms     float64
	err    string
}

func burst(nc *nats.Conn, subject string, n int, mk func(i int) (string, map[string]any)) []result {
	out := make([]result, n)
	var wg sync.WaitGroup
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			tag, req := mk(i)
			payload, _ := json.Marshal(req)
			msg, err := nc.Request(subject, payload, 35*time.Second)
			if err != nil {
				out[i] = result{tag: tag, err: err.Error()}
				return
			}
			var r map[string]any
			_ = json.Unmarshal(msg.Data, &r)
			res := result{tag: tag, ms: -1}
			if v, ok := r["StatusCode"].(float64); ok {
				res.status = int(v)
			}
			if v, ok := r["WasSuccess"].(bool); ok {
				res.ok = v
			}
			for _, k := range []string{"ResponseTimeMs", "ResponseTimeMsAvg"} {
				if v, ok := r[k].(float64); ok {
					res.ms = v
				}
			}
			out[i] = res
		}(i)
	}
	wg.Wait()
	return out
}

func stats(rs []result, tag string) string {
	var v []float64
	fails := 0
	for _, r := range rs {
		if tag != "" && r.tag != tag {
			continue
		}
		if r.err != "" || !r.ok || r.ms < 0 {
			fails++
			continue
		}
		v = append(v, r.ms)
	}
	if len(v) == 0 {
		return fmt.Sprintf("n=0 fails=%d", fails)
	}
	sort.Float64s(v)
	p := func(q float64) float64 { return v[int(math.Min(float64(len(v)-1), q*float64(len(v))))] }
	return fmt.Sprintf("n=%d fails=%d min=%.1f p50=%.1f p90=%.1f max=%.1f", len(v), fails, v[0], p(0.5), p(0.9), v[len(v)-1])
}

func main() {
	nc, err := nats.Connect("nats://127.0.0.1:4222")
	if err != nil {
		fmt.Println(err)
		os.Exit(1)
	}
	defer nc.Close()

	scenarios := []scenario{}
	if len(os.Args) > 1 && os.Args[1] == "scale" {
		for _, n := range []int{1, 5, 10, 20, 40} {
			scenarios = append(scenarios,
				scenario{fmt.Sprintf("%dx h2 TLS new conn, 100ms delay", n), "HTTP", n, func(int) (string, map[string]any) {
					return "", map[string]any{"URL": "https://172.30.0.80:8443/delay?ms=100"}
				}, nil},
				scenario{fmt.Sprintf("%dx h1 new conn, 100ms delay", n), "HTTP", n, func(int) (string, map[string]any) {
					return "", map[string]any{"URL": "http://172.30.0.80:8080/delay?ms=100"}
				}, nil})
		}
	} else {
		scenarios = defaultScenarios()
	}
	run(nc, scenarios)
}

type scenario struct {
	name, kind string
	n          int
	mk         func(i int) (string, map[string]any)
	tags       []string
}

func defaultScenarios() []scenario {
	return []scenario{
		{"60x h1 new conn, 100ms delay", "HTTP", 60, func(int) (string, map[string]any) {
			return "", map[string]any{"URL": "http://172.30.0.80:8080/delay?ms=100"}
		}, nil},
		{"60x h2 TLS new conn, 100ms delay", "HTTP", 60, func(int) (string, map[string]any) {
			return "", map[string]any{"URL": "https://172.30.0.80:8443/delay?ms=100"}
		}, nil},
		{"60x h2 TLS reuse, 100ms delay", "HTTP", 60, func(int) (string, map[string]any) {
			return "", map[string]any{"URL": "https://172.30.0.80:8443/delay?ms=100", "EnableConnectionReuse": true}
		}, nil},
		{"40x delay.chaika.me new conn", "HTTP", 40, func(int) (string, map[string]any) {
			return "", map[string]any{"URL": "https://delay.chaika.me/", "ReturnBody": false}
		}, nil},
		{"30x ping, mixed targets", "PING", 30, func(i int) (string, map[string]any) {
			if i%2 == 0 {
				return "local 172.30.0.80", map[string]any{"Hostname": "172.30.0.80", "PingCount": 3, "TimeoutMs": 3000}
			}
			return "1.1.1.1", map[string]any{"Hostname": "1.1.1.1", "PingCount": 3, "TimeoutMs": 3000}
		}, []string{"local 172.30.0.80", "1.1.1.1"}},
	}
}

func run(nc *nats.Conn, scenarios []scenario) {
	for _, sc := range scenarios {
		fmt.Println("==", sc.name)
		for _, w := range []struct{ name, loc string }{{"net", "NETE"}, {"go", "GOE"}} {
			start := time.Now()
			rs := burst(nc, sc.kind+"-"+w.loc, sc.n, sc.mk)
			wall := time.Since(start).Round(time.Millisecond)
			if sc.tags == nil {
				fmt.Printf("   %-3s wall=%-7v %s\n", w.name, wall, stats(rs, ""))
				continue
			}
			for _, tag := range sc.tags {
				fmt.Printf("   %-3s %-18s %s\n", w.name, tag, stats(rs, tag))
			}
		}
	}
}
