package worker

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"action-delay-api-worker/config"
	"action-delay-api-worker/metrics"
	"action-delay-api-worker/models"
	"action-delay-api-worker/ready"
	"action-delay-api-worker/services"

	"github.com/klauspost/compress/zstd"
	"github.com/nats-io/nats.go"
)

// NATS messages are small JSON documents coded one at a time with EncodeAll/DecodeAll, so the
// coders run single-threaded with small buffers. klauspost/zstd defaults to one worker per CPU,
// each with megabytes of buffers, which put a 4-CPU node at ~300MB (vs ~45MB on 1 CPU).
// The decoder is capped at natsMaxDecodedSize: by default it allows 64 GiB and allocates whatever
// a frame header claims, so one small message could run the node out of memory.
var (
	natsDecoderOptions = []zstd.DOption{zstd.WithDecoderConcurrency(1), zstd.WithDecoderLowmem(true), zstd.WithDecoderMaxMemory(natsMaxDecodedSize)}
	natsEncoderOptions = []zstd.EOption{zstd.WithEncoderConcurrency(1), zstd.WithWindowSize(1 << 20), zstd.WithLowerEncoderMem(true)}
)

// natsMaxDecodedSize bounds a decompressed NATS message. Requests are a few KB of JSON; the largest
// carry a Base64Body, and NATS caps a message at 1 MB by default, so 16 MB leaves ample room.
const natsMaxDecodedSize = 16 << 20

// Build is the image's version, set when the image is built.
var Build = "dev"

// connectionName is what NATS lists for this worker. The rollout service on PDX reads it to see
// which version each location runs, so it always has these three parts.
func connectionName(location string) string {
	return "adp-worker " + strings.ReplaceAll(location, " ", "-") + " " + Build
}

// redactURL drops any credentials (user:password or a token) from a NATS URL before it is
// logged, used as a metrics label or served on /health.
func redactURL(raw string) string {
	at := strings.LastIndex(raw, "@")
	if at < 0 {
		return raw
	}
	scheme := ""
	if i := strings.Index(raw, "://"); i >= 0 && i < at {
		scheme = raw[:i+3]
	}
	return scheme + "redacted@" + raw[at+1:]
}

// natsDialer connects to NATS servers named like the C# worker would find them. Go's resolver
// reads /etc/resolv.conf and stops at the first "no such host", so a host listing public resolvers
// before Tailscale's (seen on 6 nodes) cannot resolve tailnet names that glibc + systemd-resolved
// find. On "not found" it asks each listed nameserver in turn (search domains still apply).
type natsDialer struct{ net.Dialer }

func (d *natsDialer) Dial(network, address string) (net.Conn, error) {
	conn, err := d.Dialer.Dial(network, address)
	var dnsErr *net.DNSError
	if err == nil || !errors.As(err, &dnsErr) || !dnsErr.IsNotFound {
		return conn, err
	}
	host, port, splitErr := net.SplitHostPort(address)
	if splitErr != nil {
		return nil, err
	}
	for _, ns := range resolvConfNameservers("/etc/resolv.conf") {
		r := &net.Resolver{PreferGo: true, Dial: func(ctx context.Context, network, _ string) (net.Conn, error) {
			var nd net.Dialer
			return nd.DialContext(ctx, network, net.JoinHostPort(ns, "53"))
		}}
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		addrs, lookupErr := r.LookupHost(ctx, host)
		cancel()
		if lookupErr != nil {
			continue
		}
		for _, addr := range addrs {
			if c, dialErr := d.Dialer.Dial(network, net.JoinHostPort(addr, port)); dialErr == nil {
				return c, nil
			}
		}
	}
	return nil, err
}

func resolvConfNameservers(path string) []string {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil
	}
	var servers []string
	for _, line := range strings.Split(string(data), "\n") {
		if f := strings.Fields(line); len(f) >= 2 && f[0] == "nameserver" {
			servers = append(servers, f[1])
		}
	}
	return servers
}

// shutdownGrace is how long shutdown waits for requests already being handled, so a restart
// (e.g. during a rollout) still answers them. It covers Core's longest TimeoutMs (40s, Workers AI;
// perf probes use 30s). systemd's default TimeoutStopSec (90s) leaves room for it.
const shutdownGrace = 45 * time.Second

type Worker struct {
	cfg         *config.Config
	logger      *slog.Logger
	httpService *services.HTTPService
	dnsService  *services.DNSService
	pingService *services.PingService

	zstdDict []byte

	decoderPool sync.Pool
	encoderPool sync.Pool

	inflight sync.WaitGroup // requests being handled, waited for on shutdown

	tellReady sync.Once

	// NATS connection tracking for health checks
	connMu      sync.RWMutex
	connections []*nats.Conn
	connected   atomic.Bool
}

func NewWithDict(cfg *config.Config, logger *slog.Logger, dict []byte) *Worker {
	// Pool constructors cannot report errors, and a nil coder would panic on every compressed
	// message, so check the dictionary once and fall back to plain zstd if it does not load.
	if len(dict) > 0 {
		if d, err := zstd.NewReader(nil, zstd.WithDecoderDicts(dict)); err != nil {
			logger.Error("zstd dictionary unusable, continuing without it", "error", err)
			dict = nil
		} else {
			d.Close()
		}
	}
	if len(dict) > 0 {
		logger.Info("using provided zstd dictionary", "bytes", len(dict))
	}
	if cfg.DumpToDirectoryForDictionaryTraining {
		if err := os.MkdirAll("Dump", 0755); err != nil {
			logger.Error("failed to create Dump directory for dict training", "error", err)
		} else {
			logger.Info("dict training dump enabled, writing to Dump/")
		}
	}

	return &Worker{
		cfg:         cfg,
		logger:      logger.With("component", "worker"),
		httpService: services.NewHTTPService(cfg, logger),
		dnsService:  services.NewDNSService(cfg, logger),
		pingService: services.NewPingService(cfg, logger),
		zstdDict:    dict,
		decoderPool: sync.Pool{
			New: func() any {
				opts := natsDecoderOptions
				if len(dict) > 0 {
					opts = append(opts[:len(opts):len(opts)], zstd.WithDecoderDicts(dict))
				}
				d, _ := zstd.NewReader(nil, opts...)
				return d
			},
		},
		encoderPool: sync.Pool{
			New: func() any {
				opts := natsEncoderOptions
				if len(dict) > 0 {
					opts = append(opts[:len(opts):len(opts)], zstd.WithEncoderDict(dict))
				}
				e, _ := zstd.NewWriter(nil, opts...)
				return e
			},
		},
	}
}

func (w *Worker) Run(ctx context.Context) error {
	if len(w.cfg.NATSConnectionURLs) == 0 {
		w.logger.Info("No NATS URLs configured, skipping NATS worker")
		return nil
	}

	var wg sync.WaitGroup
	for _, url := range w.cfg.NATSConnectionURLs {
		wg.Add(1)
		go func(natsURL string) {
			defer wg.Done()
			w.runNATSConnection(ctx, natsURL)
		}(url)
	}

	wg.Wait()
	return nil
}

// What the worker tells the health checks about itself, on WORKER.<location>.
const (
	stateLeaving = "leaving"
	stateStarted = "started"
)

// Leaving tells the health checks on every connection that this worker goes offline soon, so that
// they take the location off the roster before it does. They put it back when it is there again, and
// after 15 minutes in any case.
func (w *Worker) Leaving() {
	w.connMu.RLock()
	defer w.connMu.RUnlock()
	for _, nc := range w.connections {
		w.tell(nc, stateLeaving)
	}
}

func (w *Worker) tell(nc *nats.Conn, state string) {
	err := nc.Publish("WORKER."+w.cfg.Location, []byte(state))
	if err == nil {
		err = nc.FlushTimeout(2 * time.Second)
	}
	if err != nil {
		w.logger.Warn("could not tell the health checks", "state", state, "error", err, "url", redactURL(nc.ConnectedUrl()))
		return
	}
	w.logger.Info("told the health checks", "state", state, "url", redactURL(nc.ConnectedUrl()))
}

func (w *Worker) runNATSConnection(ctx context.Context, natsURL string) {
	label := redactURL(natsURL)
	started := false
	for {
		select {
		case <-ctx.Done():
			return
		default:
		}

		// Cancelled on shutdown, and when nats.go closes the connection for good (it gives up
		// reconnecting after repeated auth errors, for one). The loop below then connects afresh
		// instead of the worker staying up with no subscriptions.
		connCtx, connClosed := context.WithCancel(ctx)
		opts := []nats.Option{
			nats.ClosedHandler(func(_ *nats.Conn) { connClosed() }),
			nats.SetCustomDialer(&natsDialer{Dialer: net.Dialer{Timeout: nats.DefaultTimeout}}),
			nats.Name(connectionName(w.cfg.Location)),
			nats.MaxReconnects(-1),
			nats.ReconnectWait(nats.DefaultReconnectWait),
			nats.DisconnectErrHandler(func(_ *nats.Conn, err error) {
				w.updateConnectionStatus()
				metrics.NATSConnected(label, false)
				if err != nil {
					w.logger.Warn("NATS disconnected", "error", err, "url", label)
				}
			}),
			nats.ReconnectHandler(func(_ *nats.Conn) {
				w.updateConnectionStatus()
				metrics.NATSConnected(label, true)
				metrics.NATSReconnect(label)
				w.logger.Info("NATS reconnected", "url", label)
			}),
		}
		if w.cfg.NATSCredentialsFile != "" {
			opts = append(opts, nats.UserCredentials(w.cfg.NATSCredentialsFile))
		}
		nc, err := nats.Connect(natsURL, opts...)
		if err != nil {
			connClosed()
			w.logger.Error("failed to connect to NATS", "error", err, "url", label)
			w.updateConnectionStatus()
			select {
			case <-ctx.Done():
				return
			case <-time.After(5 * time.Second):
				continue
			}
		}

		// Track connection
		w.connMu.Lock()
		w.connections = append(w.connections, nc)
		w.connMu.Unlock()
		w.updateConnectionStatus()

		w.logger.Info("connected to NATS", "url", label)
		metrics.NATSConnected(label, true)
		w.tellReady.Do(func() {
			if err := ready.Tell(); err != nil {
				w.logger.Error("could not report that the worker is ready", "error", err)
			}
		})

		if !started { // not again when only the connection is new
			started = true
			go w.tell(nc, stateStarted)
		}

		var subWg sync.WaitGroup
		subWg.Add(3)
		go func() { defer subWg.Done(); w.subscribe(connCtx, nc, "HTTP", w.handleHTTPMessage) }()
		go func() { defer subWg.Done(); w.subscribe(connCtx, nc, "DNS", w.handleDNSMessage) }()
		go func() { defer subWg.Done(); w.subscribe(connCtx, nc, "PING", w.handlePingMessage) }()
		subWg.Wait()
		connClosed()

		// Subscriptions are gone; let requests already being handled reply before closing.
		// (nc.Drain only waits for the subscription callbacks, which return immediately.)
		// A connection that is already closed cannot carry their replies, so there is nothing to wait for.
		if !nc.IsClosed() {
			w.logger.Info("waiting for in-flight requests", "url", label)
			done := make(chan struct{})
			go func() {
				w.inflight.Wait()
				close(done)
			}()
			select {
			case <-done:
			case <-time.After(shutdownGrace):
				w.logger.Warn("in-flight requests still running at shutdown, closing anyway", "url", label)
			}
		}
		_ = nc.Flush()
		nc.Close()
		w.logger.Info("NATS connection closed", "url", label)
		metrics.NATSConnected(label, false)

		// Remove from tracked connections
		w.connMu.Lock()
		for i, c := range w.connections {
			if c == nc {
				w.connections = append(w.connections[:i], w.connections[i+1:]...)
				break
			}
		}
		w.connMu.Unlock()
		w.updateConnectionStatus()

		if ctx.Err() != nil {
			return
		}
		// The connection was closed under us; pause like a failed connect before trying again.
		w.logger.Warn("NATS connection closed unexpectedly, reconnecting", "url", label)
		select {
		case <-ctx.Done():
			return
		case <-time.After(5 * time.Second):
		}
	}
}

func (w *Worker) updateConnectionStatus() {
	w.connMu.RLock()
	defer w.connMu.RUnlock()

	for _, nc := range w.connections {
		if nc.IsConnected() {
			w.connected.Store(true)
			return
		}
	}
	w.connected.Store(false)
}

// IsConnected returns true if at least one NATS connection is active
func (w *Worker) IsConnected() bool {
	return w.connected.Load()
}

// NATSStatus returns detailed NATS connection status
func (w *Worker) NATSStatus() map[string]any {
	w.connMu.RLock()
	defer w.connMu.RUnlock()

	status := map[string]any{
		"configured": len(w.cfg.NATSConnectionURLs) > 0,
		"connected":  w.connected.Load(),
	}

	var connDetails []map[string]any
	for _, nc := range w.connections {
		connDetails = append(connDetails, map[string]any{
			"url":       redactURL(nc.ConnectedUrl()),
			"connected": nc.IsConnected(),
			"status":    nc.Status().String(),
		})
	}
	status["connections"] = connDetails

	return status
}

func (w *Worker) subscribe(ctx context.Context, nc *nats.Conn, prefix string, handler func(*nats.Msg)) {
	subject := prefix + "-" + w.cfg.Location
	sub, err := nc.Subscribe(subject, func(msg *nats.Msg) {
		w.inflight.Add(1)
		go func() {
			defer w.inflight.Done()
			handler(msg)
		}()
	})
	if err != nil {
		w.logger.Error("failed to subscribe", "error", err, "subject", subject)
		return
	}
	defer sub.Unsubscribe()
	<-ctx.Done()
}

// handleMessage is a generic NATS message handler: decompress → unmarshal → process → reply.
func handleMessage[T any](w *Worker, msg *nats.Msg, process func(context.Context, *T) any, fail func(string) any) {
	typ := subjectType(msg.Subject)
	defer metrics.Inflight(typ)()
	metrics.NATSMessage(typ, "in", w.isCompressed(msg), len(msg.Data))

	// Each message runs on its own goroutine; a panic must fail this request, not the process.
	defer func() {
		if r := recover(); r != nil {
			metrics.Panic(typ)
			w.logger.Error("panic handling request", "subject", msg.Subject, "panic", r)
			w.reply(msg, fail("Unhandled Exception :("))
		}
	}()

	if len(msg.Data) == 0 {
		metrics.NATSBadRequest(typ)
		w.reply(msg, fail("Failed due to Null Request"))
		return
	}

	data := w.decompress(msg)
	var req T
	if err := json.Unmarshal(data, &req); err != nil {
		if !w.cfg.DisableLogsForErrors {
			prefix := data
			if len(prefix) > 64 {
				prefix = prefix[:64]
			}
			w.logger.Warn("failed to unmarshal request",
				"error", err,
				"compressed", w.isCompressed(msg),
				"bytes", len(data),
				"prefix_hex", hex.EncodeToString(prefix))
		}
		metrics.NATSBadRequest(typ)
		w.reply(msg, fail("Failed due to Null/unparsable Request"))
		return
	}

	w.reply(msg, process(context.Background(), &req))
}

func (w *Worker) handleHTTPMessage(msg *nats.Msg) {
	handleMessage(w, msg,
		func(ctx context.Context, req *models.HTTPRequest) any {
			return w.httpService.PerformRequestWithTiming(ctx, req)
		},
		func(s string) any { return models.FailedHTTPResponse(s) },
	)
}

func (w *Worker) handleDNSMessage(msg *nats.Msg) {
	handleMessage(w, msg,
		func(ctx context.Context, req *models.DNSRequest) any { return w.dnsService.PerformLookup(ctx, req) },
		func(s string) any { return models.FailedDNSResponse("Unknown", "Unknown", s) },
	)
}

func (w *Worker) handlePingMessage(msg *nats.Msg) {
	handleMessage(w, msg,
		func(ctx context.Context, req *models.PingRequest) any { return w.pingService.PerformPing(ctx, req) },
		func(s string) any { return models.FailedPingResponse(s) },
	)
}

func (w *Worker) isCompressed(msg *nats.Msg) bool {
	if msg.Header == nil {
		return false
	}
	return msg.Header.Get("Comp") != ""
}

func (w *Worker) decompress(msg *nats.Msg) []byte {
	if !w.isCompressed(msg) {
		return msg.Data
	}

	decoder := w.decoderPool.Get().(*zstd.Decoder)
	defer w.decoderPool.Put(decoder)

	if err := decoder.Reset(nil); err != nil {
		return msg.Data
	}

	decompressed, err := decoder.DecodeAll(msg.Data, nil)
	if err != nil {
		if !w.cfg.DisableLogsForErrors {
			w.logger.Warn("failed to zstd decompress message", "error", err, "bytes", len(msg.Data), "dictBytes", len(w.zstdDict))
		}
		return msg.Data
	}
	return decompressed
}

// dumpToFile writes the raw incoming NATS bytes and the JSON response to Dump/
// for use in Zstd dictionary training. Fire-and-forget; errors are silently ignored.
func (w *Worker) dumpToFile(rawIn []byte, respJSON []byte) {
	b := make([]byte, 8)
	if _, err := rand.Read(b); err != nil {
		return
	}
	id := hex.EncodeToString(b)
	_ = os.WriteFile(fmt.Sprintf("Dump/%s.in.json", id), rawIn, 0644)
	_ = os.WriteFile(fmt.Sprintf("Dump/%s.out.json", id), respJSON, 0644)
}

// withoutBody is the reply to send when resp is too big for a NATS message: the same answer with
// the body dropped and flagged body_too_large, like a body over the HTTP read cap. nil when there
// is no body to drop.
func withoutBody(data any) any {
	resp, ok := data.(*models.HTTPResponse)
	if !ok || resp == nil || resp.Body == "" {
		return nil
	}
	small := *resp
	small.Body = ""
	small.WasSuccess = false
	small.StatusCode = 502
	small.ProxyFailure = true
	small.FailureKind = models.FailureBodyTooLarge
	small.Info = "The Response Body was too large for a NATS reply"
	return &small
}

func (w *Worker) reply(msg *nats.Msg, data any) {
	if err := w.send(msg, data); errors.Is(err, nats.ErrMaxPayload) {
		// Core would otherwise wait out its whole timeout for a reply that can never arrive.
		if small := withoutBody(data); small != nil {
			if err := w.send(msg, small); err != nil {
				w.logger.Error("failed to send reply without its body", "error", err)
			}
		}
	}
}

func (w *Worker) send(msg *nats.Msg, data any) error {
	if msg.Reply == "" {
		return nil
	}

	jsonData, err := json.Marshal(data)
	if err != nil {
		w.logger.Error("failed to marshal response", "error", err)
		return err
	}

	if w.cfg.DumpToDirectoryForDictionaryTraining {
		go w.dumpToFile(msg.Data, jsonData)
	}

	if w.isCompressed(msg) {
		encoder := w.encoderPool.Get().(*zstd.Encoder)
		defer w.encoderPool.Put(encoder)

		compressed := encoder.EncodeAll(jsonData, nil)

		replyMsg := nats.NewMsg(msg.Reply)
		replyMsg.Data = compressed
		replyMsg.Header = nats.Header{}
		replyMsg.Header.Set("Comp", "1")

		if err := msg.RespondMsg(replyMsg); err != nil {
			w.logger.Error("failed to send compressed reply", "error", err)
			return err
		}
		metrics.NATSMessage(subjectType(msg.Subject), "out", true, len(compressed))
		return nil
	}

	if err := msg.Respond(jsonData); err != nil {
		w.logger.Error("failed to send reply", "error", err)
		return err
	}
	metrics.NATSMessage(subjectType(msg.Subject), "out", false, len(jsonData))
	return nil
}

// subjectType is the request type for metrics: "HTTP-AMS" -> "http".
func subjectType(subject string) string {
	prefix, _, _ := strings.Cut(subject, "-")
	return strings.ToLower(prefix)
}

// Services getters for HTTP handler use
func (w *Worker) HTTPService() *services.HTTPService {
	return w.httpService
}

func (w *Worker) DNSService() *services.DNSService {
	return w.dnsService
}

func (w *Worker) PingService() *services.PingService {
	return w.pingService
}
