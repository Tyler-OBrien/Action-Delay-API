// probe sends N identical requests to one worker and prints rtt - ResponseTimeMs (≈ DNS + overhead).
package main

import (
	"encoding/json"
	"flag"
	"fmt"
	"sort"
	"time"

	"github.com/nats-io/nats.go"
)

func main() {
	subj := flag.String("subj", "HTTP-NETE", "subject")
	url := flag.String("url", "https://delay.chaika.me/", "url")
	n := flag.Int("n", 40, "requests")
	raw := flag.String("raw", "", "send this JSON once and print the reply")
	flag.Parse()
	nc, err := nats.Connect("nats://127.0.0.1:4222")
	if err != nil {
		panic(err)
	}
	if *raw != "" {
		nc, _ := nats.Connect("nats://127.0.0.1:4222")
		start := time.Now()
		msg, err := nc.Request(*subj, []byte(*raw), 60*time.Second)
		if err != nil {
			fmt.Println("err", err)
			return
		}
		fmt.Printf("%v %s\n", time.Since(start).Round(time.Millisecond), msg.Data)
		return
	}
	payload, _ := json.Marshal(map[string]any{"URL": *url, "ReturnBody": false, "NoResponseHeaders": true})
	var gaps []float64
	timeouts := 0
	for i := 0; i < *n; i++ {
		start := time.Now()
		msg, err := nc.Request(*subj, payload, 35*time.Second)
		rtt := float64(time.Since(start).Microseconds()) / 1000
		if err != nil {
			fmt.Println("err", err)
			continue
		}
		var r struct {
			StatusCode     int
			ResponseTimeMs *float64
		}
		_ = json.Unmarshal(msg.Data, &r)
		if r.StatusCode == 504 {
			timeouts++
		}
		if r.ResponseTimeMs != nil {
			gaps = append(gaps, rtt-*r.ResponseTimeMs)
		}
	}
	sort.Float64s(gaps)
	if len(gaps) == 0 {
		fmt.Println("no timings")
		return
	}
	fmt.Printf("%s: %d req, %d timeouts, rtt-ResponseTimeMs p50=%.1fms p90=%.1fms max=%.1fms\n", *subj, *n, timeouts,
		gaps[len(gaps)/2], gaps[len(gaps)*9/10], gaps[len(gaps)-1])
}
