// Package live sends job updates to the website while a run is going on, as server-sent events: a
// normal GET whose answer never ends. A visitor sends nothing after that, so there is nothing to
// read from them.
//
// Each visitor has a queue of limited length. One who stops reading fills it and is disconnected,
// so one visitor can neither hold back the others nor use up the memory.
package live

import (
	"encoding/json"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/prometheus/client_golang/prometheus"

	"action-delay-api/internal/names"
)

const (
	queueLength  = 256              // events that may wait for one visitor
	quietFor     = 15 * time.Second // nginx ends an answer after 20 seconds without anything, Cloudflare after 100
	writeTimeout = 10 * time.Second
)

// Hub keeps the visitors and what each of them wants to hear about.
type Hub struct {
	names   *names.Cache
	places  *Places
	closing chan struct{}

	mu     sync.Mutex
	topics map[string]map[chan []byte]struct{}

	visitors prometheus.Gauge
	slow     prometheus.Counter
}

// NewHub returns a Hub and registers its metrics.
func NewHub(cache *names.Cache, places *Places, metrics prometheus.Registerer) *Hub {
	h := &Hub{
		names:    cache,
		places:   places,
		closing:  make(chan struct{}),
		topics:   map[string]map[chan []byte]struct{}{},
		visitors: prometheus.NewGauge(prometheus.GaugeOpts{Name: "adp_api_live_visitors", Help: "Visitors connected to the live updates."}),
		slow:     prometheus.NewCounter(prometheus.CounterOpts{Name: "adp_api_live_slow_visitors_total", Help: "Visitors disconnected because they read too slowly."}),
	}
	metrics.MustRegister(h.visitors, h.slow)
	return h
}

// JobTopic and TypeTopic are what a visitor can follow: one job with its locations, or the jobs of
// one type.
func JobTopic(name string) string     { return "job_" + name }
func TypeTopic(jobType string) string { return "type_" + jobType }

// Serve sends one visitor the events of a topic until they leave. It returns false, and has not
// answered, when there is no place for them.
func (h *Hub) Serve(w http.ResponseWriter, r *http.Request, topic string) bool {
	leave, ok := h.places.Take(r)
	if !ok {
		return false
	}
	defer leave()
	queue := make(chan []byte, queueLength)
	h.follow(topic, queue)
	defer h.unfollow(topic, queue)

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Accel-Buffering", "no") // nginx passes everything on at once
	out := http.NewResponseController(w)
	defer func() { _ = out.SetWriteDeadline(time.Time{}) }() // the connection can serve other requests
	quiet := time.NewTicker(quietFor)
	defer quiet.Stop()

	event := []byte("retry: 5000\n\n") // how long the browser waits before it connects again
	for {
		_ = out.SetWriteDeadline(time.Now().Add(writeTimeout))
		if _, err := w.Write(event); err != nil || out.Flush() != nil {
			return true
		}
		var reading bool
		select {
		case <-r.Context().Done():
			return true
		case <-h.closing: // the browser connects again by itself, to the next program
			return true
		case <-quiet.C:
			event = []byte(":\n\n") // a comment, which browsers ignore
		case event, reading = <-queue:
			if !reading {
				return true
			}
		}
	}
}

func (h *Hub) follow(topic string, queue chan []byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.topics[topic] == nil {
		h.topics[topic] = map[chan []byte]struct{}{}
	}
	h.topics[topic][queue] = struct{}{}
	h.visitors.Inc()
}

func (h *Hub) unfollow(topic string, queue chan []byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if delete(h.topics[topic], queue); len(h.topics[topic]) == 0 {
		delete(h.topics, topic)
	}
	h.visitors.Dec()
}

// Publish sends an update to everyone who follows the topic. It never waits for a visitor.
func (h *Hub) Publish(topic, kind string, update any) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if len(h.topics[topic]) == 0 {
		return
	}
	raw, err := json.Marshal(update) // on one line, as an event needs it
	if err != nil {
		slog.Error("Could not write a live update", "topic", topic, "error", err)
		return
	}
	event := []byte("event: " + kind + "\ndata: " + string(raw) + "\n\n")
	for queue := range h.topics[topic] {
		select {
		case queue <- event:
		default:
			delete(h.topics[topic], queue)
			close(queue)
			h.slow.Inc()
		}
	}
}

// Close ends every visitor's answer. Call it once.
func (h *Hub) Close() { close(h.closing) }
