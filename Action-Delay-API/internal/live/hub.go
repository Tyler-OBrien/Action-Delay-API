// Package live sends job updates to the website while a run is going on. It speaks SignalR, the
// protocol of the website's client, over WebSockets.
//
// Each visitor has a queue of limited length and one goroutine that writes from it. A visitor who
// stops reading fills that queue and is disconnected, so one visitor can neither hold back the
// others nor use up the memory.
package live

import (
	"context"
	"crypto/rand"
	"fmt"
	"log/slog"
	"net/http"
	"net/netip"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/prometheus/client_golang/prometheus"

	"action-delay-api/internal/names"
)

const (
	queueLength    = 256              // messages that may wait for one visitor
	maxMessageSize = 1024             // of what a visitor sends
	pingEvery      = 15 * time.Second // .NET's defaults, which the website's client expects
	silentFor      = 30 * time.Second // the client pings every 15 seconds
	writeTimeout   = 10 * time.Second

	maxVisitors   = 1000 // on this server; nginx in front needs two of its connections for each
	maxPerAddress = 50   // an office or a mobile network can share one address
)

// Hub keeps the visitors and the groups they are in.
type Hub struct {
	names *names.Cache

	mu     sync.RWMutex
	groups map[string]map[*visitor]struct{}

	placesMu  sync.Mutex
	taken     int
	byAddress map[string]int

	// Close first asks the visitors to leave, by closing the channel, and then ends the context.
	closing chan struct{}
	ctx     context.Context
	stop    context.CancelFunc
	open    sync.WaitGroup

	visitors prometheus.Gauge
	slow     prometheus.Counter
}

// NewHub returns a Hub and registers its metrics.
func NewHub(cache *names.Cache, metrics prometheus.Registerer) *Hub {
	h := &Hub{
		names:     cache,
		groups:    map[string]map[*visitor]struct{}{},
		byAddress: map[string]int{},
		closing:   make(chan struct{}),
		visitors:  prometheus.NewGauge(prometheus.GaugeOpts{Name: "adp_api_live_visitors", Help: "Visitors connected to the live updates."}),
		slow:      prometheus.NewCounter(prometheus.CounterOpts{Name: "adp_api_live_slow_visitors_total", Help: "Visitors disconnected because they read too slowly."}),
	}
	h.ctx, h.stop = context.WithCancel(context.Background())
	metrics.MustRegister(h.visitors, h.slow)
	return h
}

// visitor is one connection.
type visitor struct {
	hub      *Hub
	protocol protocol
	binary   bool
	queue    chan []byte
	groups   map[string]struct{} // guarded by hub.mu
	stop     context.CancelFunc
}

// Negotiate answers the request a SignalR client makes before it connects.
func (h *Hub) Negotiate(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	fmt.Fprintf(w, `{"negotiateVersion":1,"connectionId":%q,"connectionToken":%q,`+
		`"availableTransports":[{"transport":"WebSockets","transferFormats":["Text","Binary"]}]}`, rand.Text(), rand.Text())
}

// Connect serves one visitor until they leave.
func (h *Hub) Connect(w http.ResponseWriter, r *http.Request) {
	if !strings.EqualFold(r.Header.Get("Upgrade"), "websocket") {
		http.Error(w, "Connection ID required", http.StatusBadRequest) // as .NET says it
		return
	}
	address := visitorAddress(r)
	if !h.enter(address) {
		w.Header().Set("Retry-After", "60")
		http.Error(w, "Too many connections", http.StatusServiceUnavailable)
		return
	}
	defer h.exit(address)
	// Everything here is public and read-only, so any website may connect.
	connection, err := websocket.Accept(w, r, &websocket.AcceptOptions{InsecureSkipVerify: true})
	if err != nil {
		return // Accept has answered
	}
	h.open.Add(1)
	defer h.open.Done()
	defer connection.CloseNow()
	connection.SetReadLimit(maxMessageSize)

	ctx, stop := context.WithCancel(h.ctx)
	defer stop()
	v := &visitor{hub: h, queue: make(chan []byte, queueLength), groups: map[string]struct{}{}, stop: stop}
	if !v.shakeHands(ctx, connection) {
		return
	}
	h.visitors.Inc()
	defer h.visitors.Dec()
	defer h.leaveAll(v)

	written := make(chan struct{})
	go func() {
		defer close(written)
		defer stop()
		v.write(ctx, connection)
	}()
	v.read(ctx, connection)
	stop()
	<-written
}

// visitorAddress is who Cloudflare says is connecting. An IPv6 visitor has at least a /64 to pick
// addresses from, so that counts as one. It is empty for those who come through another CDN: they
// share its addresses, so only the limit for everyone together holds for them.
func visitorAddress(r *http.Request) string {
	address, err := netip.ParseAddr(r.Header.Get("CF-Connecting-IP"))
	if err != nil {
		return ""
	}
	if address = address.Unmap(); address.Is6() {
		network, _ := address.WithZone("").Prefix(64)
		return network.String()
	}
	return address.String()
}

// enter takes a place, and says whether there was one. A connection without an address only counts
// towards the total.
func (h *Hub) enter(address string) bool {
	h.placesMu.Lock()
	defer h.placesMu.Unlock()
	if h.taken >= maxVisitors || (address != "" && h.byAddress[address] >= maxPerAddress) {
		return false
	}
	h.taken++
	if address != "" {
		h.byAddress[address]++
	}
	return true
}

func (h *Hub) exit(address string) {
	h.placesMu.Lock()
	defer h.placesMu.Unlock()
	h.taken--
	if address == "" {
		return
	}
	if h.byAddress[address]--; h.byAddress[address] == 0 {
		delete(h.byAddress, address)
	}
}

func (v *visitor) shakeHands(ctx context.Context, connection *websocket.Conn) bool {
	ctx, cancel := context.WithTimeout(ctx, writeTimeout)
	defer cancel()
	_, frame, err := connection.Read(ctx)
	if err != nil {
		return false
	}
	v.protocol, err = handshake(frame)
	if err != nil {
		refusal, _ := jsonProtocol{}.encode(map[string]string{"error": err.Error()})
		_ = connection.Write(ctx, websocket.MessageText, refusal)
		_ = connection.Close(websocket.StatusNormalClosure, "")
		return false
	}
	_, v.binary = v.protocol.(binaryProtocol)
	return connection.Write(ctx, v.kind(), []byte{'{', '}', recordEnd}) == nil
}

func (v *visitor) kind() websocket.MessageType {
	if v.binary {
		return websocket.MessageBinary
	}
	return websocket.MessageText
}

// write sends what is queued, and a ping when there was nothing for a while.
func (v *visitor) write(ctx context.Context, connection *websocket.Conn) {
	idle := time.NewTimer(pingEvery)
	defer idle.Stop()
	for {
		var frame []byte
		select {
		case <-ctx.Done():
			return
		case <-idle.C:
			frame = v.protocol.ping()
		case frame = <-v.queue:
		case <-v.hub.closing: // the client connects again, to the next program
			goodbye, cancel := context.WithTimeout(ctx, time.Second)
			defer cancel()
			_ = connection.Write(goodbye, v.kind(), v.protocol.close("", true))
			return
		}
		writing, cancel := context.WithTimeout(ctx, writeTimeout)
		err := connection.Write(writing, v.kind(), frame)
		cancel()
		if err != nil {
			return
		}
		idle.Reset(pingEvery)
	}
}

// read handles what the visitor sends, until they leave or are silent for too long.
func (v *visitor) read(ctx context.Context, connection *websocket.Conn) {
	for {
		waiting, cancel := context.WithTimeout(ctx, silentFor)
		_, frame, err := connection.Read(waiting)
		cancel()
		if err != nil {
			return
		}
		messages, err := v.protocol.decode(frame)
		if err != nil {
			_ = connection.Close(websocket.StatusProtocolError, "")
			return
		}
		for _, m := range messages {
			switch m.Type {
			case closing:
				return
			case invocation, streamInvocation:
				failure := v.invoke(m)
				if m.InvocationID != "" {
					v.send(v.protocol.completion(m.InvocationID, failure))
				}
			}
		}
	}
}

// invoke runs a method and returns what went wrong. A job or type that doesn't exist is ignored.
func (v *visitor) invoke(m message) (failure string) {
	method := strings.ToLower(m.Target)
	if method == "subscribetoalljobs" && len(m.Arguments) == 0 {
		v.hub.join(v, "all_jobs")
		return ""
	}
	name, err := m.text()
	if err != nil {
		return fmt.Sprintf("Failed to invoke '%s' due to an error on the server.", m.Target)
	}
	switch method {
	case "subscribetojob":
		if job, ok := v.hub.names.Job(name); ok {
			v.hub.join(v, "job_"+job.Name)
		}
	case "unsubscribetojob":
		if job, ok := v.hub.names.Job(name); ok {
			v.hub.leave(v, "job_"+job.Name)
		}
	case "subscribetotype":
		if jobType, ok := v.hub.names.Type(name); ok {
			v.hub.join(v, "type_"+jobType)
		}
	default:
		return fmt.Sprintf("Failed to invoke '%s' due to an error on the server. HubException: Method does not exist.", m.Target)
	}
	return ""
}

// send queues a message, and disconnects a visitor whose queue is full. It never waits.
func (v *visitor) send(frame []byte) {
	select {
	case v.queue <- frame:
	default:
		v.hub.slow.Inc()
		v.stop()
	}
}

func (h *Hub) join(v *visitor, group string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.groups[group] == nil {
		h.groups[group] = map[*visitor]struct{}{}
	}
	h.groups[group][v] = struct{}{}
	v.groups[group] = struct{}{}
}

func (h *Hub) leave(v *visitor, group string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.remove(v, group)
}

func (h *Hub) leaveAll(v *visitor) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for group := range v.groups {
		h.remove(v, group)
	}
}

func (h *Hub) remove(v *visitor, group string) {
	delete(v.groups, group)
	delete(h.groups[group], v)
	if len(h.groups[group]) == 0 {
		delete(h.groups, group)
	}
}

// Publish sends an update to a group. Each protocol's message is written once, however many
// visitors there are.
func (h *Hub) Publish(group, target, subject string, update any) {
	h.mu.RLock()
	defer h.mu.RUnlock()
	var frames [2][]byte
	for v := range h.groups[group] {
		which := 0
		if v.binary {
			which = 1
		}
		if frames[which] == nil {
			frame, err := v.protocol.invocation(target, subject, update)
			if err != nil {
				slog.Error("Could not write a live update", "subject", subject, "error", err)
				return
			}
			frames[which] = frame
		}
		v.send(frames[which])
	}
}

// Close asks every visitor to connect again and waits until they are gone, which takes a moment
// for those who stopped reading. Call it once.
func (h *Hub) Close() {
	close(h.closing)
	defer time.AfterFunc(2*time.Second, h.stop).Stop()
	h.open.Wait()
	h.stop()
}
