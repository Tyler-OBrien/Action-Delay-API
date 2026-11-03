// Package metrics exposes worker metrics for Prometheus. Per-host series are limited to the
// busiest hosts (see hostLabeler); everything else is reported as host="_other".
package metrics

import (
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/promhttp"
)

const ns = "adp_worker"

var (
	buildInfo = prometheus.NewGaugeVec(prometheus.GaugeOpts{
		Namespace: ns, Name: "build_info", Help: "Worker version and location (value is always 1).",
	}, []string{"version", "location"})

	requests = prometheus.NewCounterVec(prometheus.CounterOpts{
		Namespace: ns, Name: "requests_total",
		Help: "Requests handled, by type (http, dns, ping) and outcome (ok, or the FailureKind).",
	}, []string{"type", "outcome"})

	duration = prometheus.NewHistogramVec(prometheus.HistogramOpts{
		Namespace: ns, Name: "request_duration_seconds",
		Help:    "Measured response time (ResponseTimeMs / ResponseTimeMsAvg) of answered requests.",
		Buckets: []float64{.005, .01, .025, .05, .1, .25, .5, 1, 2.5, 5, 10, 30},
	}, []string{"type"})

	inflight = prometheus.NewGaugeVec(prometheus.GaugeOpts{
		Namespace: ns, Name: "inflight_requests", Help: "Requests being handled right now.",
	}, []string{"type"})

	retries = prometheus.NewCounterVec(prometheus.CounterOpts{
		Namespace: ns, Name: "retries_total", Help: "Attempts beyond the first, by type.",
	}, []string{"type"})

	hostRequests = prometheus.NewCounterVec(prometheus.CounterOpts{
		Namespace: ns, Name: "host_requests_total",
		Help: "Requests per target host (HTTP host, DNS server, ping host) and outcome.",
	}, []string{"type", "host", "outcome"})

	hostDuration = prometheus.NewSummaryVec(prometheus.SummaryOpts{
		Namespace: ns, Name: "host_request_duration_seconds",
		Help: "Measured response time per host (sum and count only; divide for the average).",
	}, []string{"type", "host"})

	hostRetries = prometheus.NewCounterVec(prometheus.CounterOpts{
		Namespace: ns, Name: "host_retries_total", Help: "Attempts beyond the first, per host.",
	}, []string{"type", "host"})

	httpStatus = prometheus.NewCounterVec(prometheus.CounterOpts{
		Namespace: ns, Name: "http_responses_total", Help: "HTTP answers per host by status class.",
	}, []string{"host", "class"})

	httpConns = prometheus.NewCounterVec(prometheus.CounterOpts{
		Namespace: ns, Name: "http_connections_total",
		Help: "Connections used per host, by whether a pooled connection was reused.",
	}, []string{"host", "reused"})

	dnsResponses = prometheus.NewCounterVec(prometheus.CounterOpts{
		Namespace: ns, Name: "dns_responses_total", Help: "DNS answers per server by response code.",
	}, []string{"host", "rcode"})

	dnsUnanswered = prometheus.NewCounterVec(prometheus.CounterOpts{
		Namespace: ns, Name: "dns_tries_unanswered_total",
		Help: "DNS tries that got no answer before the per-try timeout (packet loss), per server.",
	}, []string{"host"})

	pingSent = prometheus.NewCounterVec(prometheus.CounterOpts{
		Namespace: ns, Name: "ping_packets_sent_total", Help: "ICMP echo requests sent per host.",
	}, []string{"host"})

	pingReceived = prometheus.NewCounterVec(prometheus.CounterOpts{
		Namespace: ns, Name: "ping_packets_received_total", Help: "Matching ICMP echo replies per host.",
	}, []string{"host"})

	natsConnected = prometheus.NewGaugeVec(prometheus.GaugeOpts{
		Namespace: ns, Name: "nats_connected", Help: "1 while connected to this NATS server.",
	}, []string{"server"})

	natsReconnects = prometheus.NewCounterVec(prometheus.CounterOpts{
		Namespace: ns, Name: "nats_reconnects_total", Help: "Reconnects to this NATS server.",
	}, []string{"server"})

	natsMessages = prometheus.NewCounterVec(prometheus.CounterOpts{
		Namespace: ns, Name: "nats_messages_total",
		Help: "NATS messages by type and direction (in = requests, out = replies), compressed or not.",
	}, []string{"type", "direction", "compressed"})

	natsBytes = prometheus.NewCounterVec(prometheus.CounterOpts{
		Namespace: ns, Name: "nats_bytes_total", Help: "NATS payload bytes on the wire, by direction.",
	}, []string{"direction"})

	natsBadRequests = prometheus.NewCounterVec(prometheus.CounterOpts{
		Namespace: ns, Name: "nats_bad_requests_total", Help: "Requests that were empty or could not be parsed.",
	}, []string{"type"})

	panics = prometheus.NewCounterVec(prometheus.CounterOpts{
		Namespace: ns, Name: "panics_recovered_total", Help: "Panics recovered while handling a request.",
	}, []string{"type"})
)

func init() {
	prometheus.MustRegister(buildInfo, requests, duration, inflight, retries, hostRequests, hostDuration,
		hostRetries, httpStatus, httpConns, dnsResponses, dnsUnanswered, pingSent, pingReceived,
		natsConnected, natsReconnects, natsMessages, natsBytes, natsBadRequests, panics)
	hosts.onEvict = func(host string) {
		for _, v := range []interface{ DeletePartialMatch(prometheus.Labels) int }{
			hostRequests, hostDuration, hostRetries, httpStatus, httpConns, dnsResponses, dnsUnanswered,
			pingSent, pingReceived,
		} {
			v.DeletePartialMatch(prometheus.Labels{"host": host})
		}
	}
	go hosts.rerankEvery(5 * time.Minute)
}

// Handler serves /metrics (default registry: these plus Go runtime and process metrics).
func Handler() http.Handler { return promhttp.Handler() }

func SetBuildInfo(version, location string) { buildInfo.WithLabelValues(version, location).Set(1) }

// Request outcome for the per-type and per-host counters: "ok" when the target answered
// (any status), otherwise the FailureKind (or "failed" when none was set).
func outcome(failureKind string, answered bool) string {
	if answered {
		return "ok"
	}
	if failureKind == "" {
		return "failed"
	}
	return failureKind
}

// Observe records one finished request. ms <= 0 means no measured time (e.g. a failure).
func Observe(typ, host, failureKind string, answered bool, ms float64) {
	h := hosts.label(host)
	o := outcome(failureKind, answered)
	requests.WithLabelValues(typ, o).Inc()
	hostRequests.WithLabelValues(typ, h, o).Inc()
	if ms > 0 {
		s := ms / 1000
		duration.WithLabelValues(typ).Observe(s)
		hostDuration.WithLabelValues(typ, h).Observe(s)
	}
}

func Retry(typ, host string) {
	retries.WithLabelValues(typ).Inc()
	hostRetries.WithLabelValues(typ, hosts.label(host)).Inc()
}

func HTTPStatus(host string, code int) {
	httpStatus.WithLabelValues(hosts.label(host), strconv.Itoa(code/100)+"xx").Inc()
}

func HTTPConn(host string, reused bool) {
	httpConns.WithLabelValues(hosts.label(host), strconv.FormatBool(reused)).Inc()
}

func DNSResponse(server, rcode string) {
	dnsResponses.WithLabelValues(hosts.label(server), rcode).Inc()
}
func DNSUnanswered(server string) { dnsUnanswered.WithLabelValues(hosts.label(server)).Inc() }

func Ping(host string, sent, received int) {
	h := hosts.label(host)
	pingSent.WithLabelValues(h).Add(float64(sent))
	pingReceived.WithLabelValues(h).Add(float64(received))
}

// Inflight marks a request as being handled; call the returned func when it is done.
func Inflight(typ string) func() {
	g := inflight.WithLabelValues(typ)
	g.Inc()
	return g.Dec
}

func NATSConnected(server string, up bool) {
	v := 0.0
	if up {
		v = 1
	}
	natsConnected.WithLabelValues(server).Set(v)
}

func NATSReconnect(server string) { natsReconnects.WithLabelValues(server).Inc() }

func NATSMessage(typ, direction string, compressed bool, bytes int) {
	natsMessages.WithLabelValues(typ, direction, strconv.FormatBool(compressed)).Inc()
	natsBytes.WithLabelValues(direction).Add(float64(bytes))
}

func NATSBadRequest(typ string) { natsBadRequests.WithLabelValues(typ).Inc() }
func Panic(typ string)          { panics.WithLabelValues(typ).Inc() }

// NormalizeHost lower-cases a host for labels and strips a trailing dot.
func NormalizeHost(h string) string { return strings.TrimSuffix(strings.ToLower(h), ".") }
