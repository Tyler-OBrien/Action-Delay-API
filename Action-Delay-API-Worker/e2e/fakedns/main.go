// fakedns answers *.test names with scripted behaviour and forwards everything else to 1.1.1.1
// after a fixed delay, so tests can check that DNS time is excluded from HTTP response times.
package main

import (
	"log"
	"net"
	"strings"
	"sync"
	"time"

	"github.com/miekg/dns"
)

const forwardDelay = 250 * time.Millisecond

var (
	mu     sync.Mutex
	counts = map[string]int{}
)

func next(name string) int {
	mu.Lock()
	defer mu.Unlock()
	counts[name]++
	return counts[name]
}

func a(r *dns.Msg, ip string) *dns.Msg {
	m := new(dns.Msg)
	m.SetReply(r)
	m.Answer = append(m.Answer, &dns.A{
		Hdr: dns.RR_Header{Name: r.Question[0].Name, Rrtype: dns.TypeA, Class: dns.ClassINET, Ttl: 300},
		A:   net.ParseIP(ip),
	})
	return m
}

func rcode(r *dns.Msg, code int) *dns.Msg {
	m := new(dns.Msg)
	m.SetRcode(r, code)
	return m
}

func handler(tcp bool) dns.HandlerFunc {
	return func(w dns.ResponseWriter, r *dns.Msg) {
		if len(r.Question) == 0 {
			return
		}
		q := r.Question[0]
		name := strings.ToLower(q.Name)
		switch name {
		case "ok.test.":
			_ = w.WriteMsg(a(r, "192.0.2.1"))
		case "nx.test.":
			_ = w.WriteMsg(rcode(r, dns.RcodeNameError))
		case "servfail.test.":
			_ = w.WriteMsg(rcode(r, dns.RcodeServerFailure))
		case "flaky.test.": // SERVFAIL, SERVFAIL, answer, repeating
			if next(name)%3 != 0 {
				_ = w.WriteMsg(rcode(r, dns.RcodeServerFailure))
				return
			}
			_ = w.WriteMsg(a(r, "192.0.2.2"))
		case "slow.test.":
			time.Sleep(300 * time.Millisecond)
			_ = w.WriteMsg(a(r, "192.0.2.3"))
		case "big.test.": // truncated over UDP, full answer over TCP
			if !tcp {
				m := new(dns.Msg)
				m.SetReply(r)
				m.Truncated = true
				_ = w.WriteMsg(m)
				return
			}
			_ = w.WriteMsg(a(r, "192.0.2.4"))
		case "timeout.test.":
			// never answer
		default:
			if strings.HasSuffix(name, ".test.") {
				_ = w.WriteMsg(rcode(r, dns.RcodeNameError))
				return
			}
			time.Sleep(forwardDelay)
			c := &dns.Client{Timeout: 3 * time.Second}
			if tcp {
				c.Net = "tcp"
			}
			fwd := r.Copy()
			resp, _, err := c.Exchange(fwd, "1.1.1.1:53")
			if err != nil {
				_ = w.WriteMsg(rcode(r, dns.RcodeServerFailure))
				return
			}
			resp.Id = r.Id
			_ = w.WriteMsg(resp)
		}
	}
}

func main() {
	go func() {
		log.Fatal((&dns.Server{Addr: ":53", Net: "tcp", Handler: handler(true)}).ListenAndServe())
	}()
	log.Printf("fakedns listening on :53")
	log.Fatal((&dns.Server{Addr: ":53", Net: "udp", Handler: handler(false)}).ListenAndServe())
}
