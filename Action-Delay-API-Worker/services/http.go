package services

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"math"
	"net"
	"net/http"
	"net/http/httptrace"
	"net/url"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"action-delay-api-worker/config"
	"action-delay-api-worker/metrics"
	"action-delay-api-worker/models"

	"github.com/andybalholm/brotli"
	"github.com/klauspost/compress/zstd"
	quic "github.com/quic-go/quic-go"
	"github.com/quic-go/quic-go/http3"
	"golang.org/x/net/http/httpguts"
)

// WorkerVersion is sent as X-Action-Delay-API-Worker-Version and reported in build_info.
const WorkerVersion = "2.6.1-go"

const maxBodySize = 10 * 1024 * 1024 // 10 MB

// maxDecompressedSize bounds what a response may decompress to. Running out of memory kills a Go
// process (recover cannot catch it), so a small compressed body must not expand without limit.
const maxDecompressedSize = 100 * 1024 * 1024

// maxRandomBytesBody bounds RandomBytesBody for the same reason.
const maxRandomBytesBody = 100 * 1024 * 1024

// maxTimeoutMs caps a request's TimeoutMs (HTTP, DNS and ping), so a request cannot hold a
// goroutine and its buffers for hours. Core's longest is 40s (Workers AI).
const maxTimeoutMs = 120_000

// requestTimeoutMs is TimeoutMs, or def when unset, capped at maxTimeoutMs.
func requestTimeoutMs(timeoutMs *int, def int) int {
	if timeoutMs != nil && *timeoutMs > 0 {
		return min(*timeoutMs, maxTimeoutMs)
	}
	return def
}

// reusePoolLifetime is how long a shared transport serves new requests before it is replaced,
// like the C# PooledConnectionLifetime (15 min): long-lived reused connections then pick up DNS
// and routing changes instead of staying on one path forever.
var reusePoolLifetime = 15 * time.Minute

// requestBuildError is a request that cannot be sent as given (bad URL, header, body); retrying
// cannot help, so it fails at once like the C# worker's exceptions outside the retry policy.
type requestBuildError struct{ err error }

func (e *requestBuildError) Error() string { return e.err.Error() }
func (e *requestBuildError) Unwrap() error { return e.err }

// httpPhaseTimings captures per-phase timing for an HTTP request.
// Zero-value time.Time fields mean that phase was not observed (e.g. cached connection).
type httpPhaseTimings struct {
	connectStart, connectDone time.Time
	tlsStart, tlsDone         time.Time
	tlsFailed                 bool
	sent                      time.Time // just before the request was handed to the client
	wroteRequest              time.Time
	gotFirstByte              time.Time
	bodyReadDone              time.Time
	// When the request was given its connection, and how long this request's own DNS lookup had
	// taken by then (0 if it had not finished). With a pool the transport may start a dial for a
	// request and then hand it a connection that became free first; that dial carries on in the
	// background, and what it does after this point was not on the request's path.
	gotConn      time.Time
	dnsAtGotConn time.Duration
	remoteAddr   string // the address connected to
}

// phaseRecorder guards httpPhaseTimings: httptrace callbacks fire on transport goroutines for
// HTTP/2, concurrently with the request goroutine.
type phaseRecorder struct {
	mu sync.Mutex
	t  httpPhaseTimings
}

func (r *phaseRecorder) set(f func(*httpPhaseTimings)) {
	r.mu.Lock()
	f(&r.t)
	r.mu.Unlock()
}

func (r *phaseRecorder) snapshot() httpPhaseTimings {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.t
}

// ms converts a duration to milliseconds with microsecond precision.
func ms(d time.Duration) float64 {
	return float64(d.Microseconds()) / 1000.0
}

// reuseDialOptions carries per-request dial parameters through context for both
// the HTTP/1.1/2 shared transports and the HTTP/3 shared transport.
type reuseDialOptions struct {
	netType                 *models.NetType
	dnsResolveOverride      string
	customDNSServerOverride string
	dnsTime                 *atomic.Int64 // nanoseconds; written from dial goroutines
	public                  bool          // see HTTPRequest.Public
	blockedTargets          []string
	sniHost                 string // HTTP/3 only: TLS SNI override for shared transport
}

type reuseDialOptionsKey struct{}
type reuseHTTP3DialOptionsKey struct{}

// tlsHandshakeError marks a request that died during the TLS handshake (including a reset or EOF
// mid-handshake), so it is classified as a TLS failure like the C# SecureConnectionError.
type tlsHandshakeError struct{ err error }

func (e *tlsHandshakeError) Error() string { return e.err.Error() }
func (e *tlsHandshakeError) Unwrap() error { return e.err }

// dnsResolveError marks a failure to resolve the target, so it is classified as a DNS failure.
type dnsResolveError struct{ err error }

func (e *dnsResolveError) Error() string { return e.err.Error() }
func (e *dnsResolveError) Unwrap() error { return e.err }

// resolveDialIPs resolves a hostname or IP literal to a list of IPs for dialing.
// Records DNS lookup time in dnsTime if non-nil; sets 0 for IP literals.
func resolveDialIPs(ctx context.Context, resolveHost string, netType *models.NetType, customDNS string, dnsTime *atomic.Int64) ([]net.IP, error) {
	if ip := net.ParseIP(resolveHost); ip != nil {
		if dnsTime != nil {
			dnsTime.Store(0)
		}
		if err := checkTargets(resolveHost); err != nil {
			return nil, err
		}
		return []net.IP{ip}, nil
	}
	start := time.Now()
	ips, err := ResolveWithNetTypeAndServer(ctx, resolveHost, netType, customDNS)
	if dnsTime != nil {
		dnsTime.Store(int64(time.Since(start)))
	}
	if err != nil {
		return nil, &dnsResolveError{err}
	}
	if len(ips) == 0 {
		return nil, &dnsResolveError{fmt.Errorf("no addresses found for %s", resolveHost)}
	}
	return ips, nil
}

// dialQUIC tries each address in order and returns the first QUIC connection established.
// HTTP/3 is only used when asked for (HttpType=3) and kept simple: an address that does not
// answer (e.g. IPv6 where IPv6 UDP is dropped) can use up the deadline.
func dialQUIC(ctx context.Context, ips []net.IP, port string, tlsCfg *tls.Config, cfg *quic.Config, onConnect func(start, done time.Time)) (*quic.Conn, error) {
	var lastErr error
	for _, ip := range ips {
		start := time.Now()
		conn, err := quic.DialAddrEarly(ctx, net.JoinHostPort(ip.String(), port), tlsCfg, cfg)
		if err == nil {
			onConnect(start, time.Now())
			return conn, nil
		}
		lastErr = err
	}
	return nil, lastErr
}

// newResolvingDialer dials through our own resolver (DNSResolveOverride, CustomDNSServerOverride,
// NetType), trying each resolved address in order like the C# ConnectCallback.
func newResolvingDialer(opts func(ctx context.Context) reuseDialOptions) func(context.Context, string, string) (net.Conn, error) {
	dialer := &net.Dialer{
		Timeout:   30 * time.Second,
		KeepAlive: 30 * time.Second,
	}
	return func(dialCtx context.Context, network, addr string) (net.Conn, error) {
		host, port, err := net.SplitHostPort(addr)
		if err != nil {
			return nil, err
		}
		o := opts(dialCtx)
		resolveHost := host
		if o.dnsResolveOverride != "" {
			resolveHost = o.dnsResolveOverride
		}
		if o.public {
			// http.Transport dials without the request's deadline, so a public probe needs its own
			var cancel context.CancelFunc
			dialCtx, cancel = context.WithTimeout(dialCtx, publicTimeoutMs*time.Millisecond)
			defer cancel()
		}
		ips, err := resolveDialIPs(dialCtx, resolveHost, o.netType, o.customDNSServerOverride, o.dnsTime)
		if err != nil {
			return nil, err
		}
		if o.public {
			if ips, err = publicTargets(ips, o.blockedTargets); err != nil {
				return nil, err
			}
		}
		var lastErr error
		for _, ip := range ips {
			ctx, cancel := dialCtx, context.CancelFunc(func() {})
			if o.public {
				// An address that does not answer must leave time for the other one
				ctx, cancel = context.WithTimeout(dialCtx, publicDialTimeout)
			}
			conn, err := dialer.DialContext(ctx, network, net.JoinHostPort(ip.String(), port))
			cancel()
			if err == nil {
				return conn, nil
			}
			lastErr = err
		}
		return nil, lastErr
	}
}

// httpProtocols mirrors the C# request version policy: HTTP/2 or lower by default, and HTTP/1.1
// only when HttpType=1. Setting Protocols explicitly is what enables HTTP/2 on a transport with a
// custom DialContext and TLS config.
func httpProtocols(httpType *int) *http.Protocols {
	p := new(http.Protocols)
	p.SetHTTP1(true)
	if httpType == nil || *httpType != 1 {
		p.SetHTTP2(true)
	}
	return p
}

type HTTPService struct {
	cfg      *config.Config
	logger   *slog.Logger
	location string

	// Shared transports for connection reuse, one pool per reusePoolKey, replaced every
	// reusePoolLifetime.
	reuseMu              sync.Mutex
	reuseTransports      map[reusePoolKey]pooled[*http.Transport]
	reuseHTTP3Transports map[reusePoolKey]pooled[*http3.Transport]
}

type pooled[T any] struct {
	transport T
	created   time.Time
}

// pooledTransport returns the transport for key, creating it, or replacing it once it is older
// than reusePoolLifetime. A replaced transport is retired: requests already using it finish,
// then retire closes it.
func pooledTransport[T any](mu *sync.Mutex, m *map[reusePoolKey]pooled[T], key reusePoolKey, create func() T, retire func(T)) T {
	mu.Lock()
	defer mu.Unlock()
	if *m == nil {
		*m = make(map[reusePoolKey]pooled[T])
	}
	if p, ok := (*m)[key]; ok {
		if time.Since(p.created) < reusePoolLifetime {
			return p.transport
		}
		retire(p.transport)
	}
	t := create()
	(*m)[key] = pooled[T]{transport: t, created: time.Now()}
	return t
}

// reusePoolKey separates reused connections by everything that decides where a connection goes:
// a connection opened for one NetType or DNS override must not serve a request asking for
// another (an IPv6 probe riding an IPv4 connection would measure IPv4).
type reusePoolKey struct {
	netType     models.NetType
	dnsOverride string
	customDNS   string
	http1Only   bool
}

func newReusePoolKey(req *models.HTTPRequest) reusePoolKey {
	key := reusePoolKey{
		dnsOverride: req.DNSResolveOverride,
		customDNS:   req.CustomDNSServerOverride,
		http1Only:   req.HttpType != nil && *req.HttpType == 1,
	}
	if req.NetType != nil {
		key.netType = *req.NetType
	}
	return key
}

func NewHTTPService(cfg *config.Config, logger *slog.Logger) *HTTPService {
	return &HTTPService{
		cfg:      cfg,
		logger:   logger.With("service", "http"),
		location: strings.ToUpper(cfg.Location),
	}
}

// reuseTransport returns the shared HTTP/1.1-2 transport for req's pool.
func (s *HTTPService) reuseTransport(req *models.HTTPRequest) *http.Transport {
	key := newReusePoolKey(req)
	var httpType *int
	if key.http1Only {
		httpType = req.HttpType
	}
	return pooledTransport(&s.reuseMu, &s.reuseTransports, key, func() *http.Transport {
		return s.newReuseTransport(httpType)
	}, func(old *http.Transport) {
		// Busy connections finish their request and are closed as they go idle.
		old.CloseIdleConnections()
		time.AfterFunc(time.Minute, old.CloseIdleConnections)
	})
}

func (s *HTTPService) newReuseTransport(httpType *int) *http.Transport {
	return &http.Transport{
		DialContext: newResolvingDialer(func(ctx context.Context) reuseDialOptions {
			opts, _ := ctx.Value(reuseDialOptionsKey{}).(reuseDialOptions)
			return opts
		}),
		TLSClientConfig:       &tls.Config{},
		Protocols:             httpProtocols(httpType),
		DisableCompression:    true,
		MaxIdleConns:          100,
		MaxIdleConnsPerHost:   10,
		IdleConnTimeout:       90 * time.Second,
		TLSHandshakeTimeout:   10 * time.Second,
		ExpectContinueTimeout: 1 * time.Second,
	}
}

// reuseHTTP3Transport returns the shared HTTP/3 transport for req's pool.
func (s *HTTPService) reuseHTTP3Transport(req *models.HTTPRequest) *http3.Transport {
	return pooledTransport(&s.reuseMu, &s.reuseHTTP3Transports, newReusePoolKey(req), newReuseHTTP3Transport, func(old *http3.Transport) {
		// http3.Transport has no idle-only close; give requests on it time to finish first.
		time.AfterFunc(time.Minute, func() { _ = old.Close() })
	})
}

func newReuseHTTP3Transport() *http3.Transport {
	return &http3.Transport{
		DisableCompression: true,
		Dial: func(dialCtx context.Context, addr string, tlsCfg *tls.Config, cfg *quic.Config) (*quic.Conn, error) {
			host, port, _ := net.SplitHostPort(addr)
			opts, _ := dialCtx.Value(reuseHTTP3DialOptionsKey{}).(reuseDialOptions)
			resolveHost := host
			if opts.dnsResolveOverride != "" {
				resolveHost = opts.dnsResolveOverride
			}
			// Override TLS SNI with the original hostname (before any DNS override).
			if opts.sniHost != "" {
				tlsCfg = tlsCfg.Clone()
				tlsCfg.ServerName = opts.sniHost
			}
			ips, err := resolveDialIPs(dialCtx, resolveHost, opts.netType, opts.customDNSServerOverride, opts.dnsTime)
			if err != nil {
				return nil, err
			}
			return dialQUIC(dialCtx, ips, port, tlsCfg, cfg, func(time.Time, time.Time) {})
		},
	}
}

func (s *HTTPService) PerformRequest(ctx context.Context, req *models.HTTPRequest) *models.HTTPResponse {
	return s.PerformRequestWithTiming(ctx, req)
}

// httpAttempt is the outcome of one try that produced a response.
type httpAttempt struct {
	resp     *http.Response // body already read and closed
	body     []byte         // nil when the body was drained without buffering
	tooLarge bool
	bytes    int64         // body bytes read (Public only)
	bodyCut  string        // why reading stopped before the end: "size", "time" or "error" (Public only)
	elapsed  time.Duration // request sent until body read, DNS included
	dns      time.Duration
	timings  httpPhaseTimings
}

func (s *HTTPService) PerformRequestWithTiming(ctx context.Context, req *models.HTTPRequest) *models.HTTPResponse {
	if req.Public {
		return s.performPublic(ctx, req)
	}
	host := requestHost(req.URL)
	resp := s.performHTTP(ctx, req, host)
	answered := resp.FailureKind == ""
	latency := 0.0
	if answered && resp.ResponseTimeMs != nil {
		latency = *resp.ResponseTimeMs
	}
	metrics.Observe("http", host, resp.FailureKind, answered, latency)
	if answered {
		metrics.HTTPStatus(host, resp.StatusCode)
	}
	return resp
}

// performPublic runs a probe a stranger asked for under the rules in public.go.
func (s *HTTPService) performPublic(ctx context.Context, req *models.HTTPRequest) *models.HTTPResponse {
	fail := func(kind, info string) *models.HTTPResponse {
		resp := models.FailedHTTPResponse(info)
		resp.FailureKind = kind
		return resp
	}
	resp := func() *models.HTTPResponse {
		clean, err := publicHTTPRequest(req)
		if err != nil {
			return fail(models.FailureRefused, err.Error())
		}
		host := requestHost(clean.URL)
		if err := checkTargets(host); err != nil {
			return fail(models.FailureRefused, err.Error())
		}
		release, ok := acquirePublicSlot()
		if !ok {
			return fail(models.FailureBusy, publicBusyInfo)
		}
		defer release()
		return s.performHTTP(ctx, clean, host)
	}()
	resp.Public = true
	latency := 0.0
	if resp.FailureKind == "" && resp.ResponseTimeMs != nil {
		latency = *resp.ResponseTimeMs
	}
	metrics.Observe("public_http", publicMetricsHost, resp.FailureKind, resp.FailureKind == "", latency)
	return resp
}

// requestHost is the target host used for per-host metrics.
func requestHost(rawURL string) string {
	if u, err := url.Parse(rawURL); err == nil {
		return u.Hostname()
	}
	return ""
}

func (s *HTTPService) performHTTP(ctx context.Context, req *models.HTTPRequest, host string) *models.HTTPResponse {
	if req.Headers == nil {
		req.Headers = make(map[string]string)
	}

	// A refused target fails at once rather than going through the retries.
	if err := checkTargets(host, req.DNSResolveOverride, req.CustomDNSServerOverride); err != nil {
		return models.FailedHTTPResponse(err.Error())
	}

	timeout := requestTimeoutMs(req.TimeoutMs, 10000)
	// TimeoutMs bounds the whole request, retries included, so an answer reaches Core (which
	// waits 30s) even when every attempt is slow.
	ctx, cancel := context.WithTimeout(ctx, time.Duration(timeout)*time.Millisecond)
	defer cancel()

	retries := 6
	if req.RetriesCount != nil {
		retries = max(0, *req.RetriesCount)
	}

	wantsBody := req.ReturnBody == nil || *req.ReturnBody
	wantsBodyOnError := req.ReturnBodyOnError == nil || *req.ReturnBodyOnError
	wantsBodyHash := req.ReturnBodySha256 != nil && *req.ReturnBodySha256

	bodyBytes, err := requestBody(req)
	if err != nil {
		return models.FailedHTTPResponse(err.Error())
	}
	var generatedRandomBytesSha256 string
	if req.RandomBytesBody != nil {
		h := sha256.Sum256(bodyBytes)
		generatedRandomBytesSha256 = hex.EncodeToString(h[:])
	}

	var a *httpAttempt
	var lastErr error
	for attempt := 0; attempt <= retries; attempt++ {
		if attempt > 0 {
			metrics.Retry("http", host)
			delay := time.Duration(max(50, attempt*50)) * time.Millisecond
			select {
			case <-ctx.Done():
				return s.timeoutResponse(req, timeout)
			case <-time.After(delay):
			}
		}

		a, lastErr = s.doAttempt(ctx, req, bodyBytes, wantsBody, wantsBodyOnError, wantsBodyHash)
		if lastErr != nil {
			if ctx.Err() != nil {
				return s.timeoutResponse(req, timeout)
			}
			var buildErr *requestBuildError
			if errors.As(lastErr, &buildErr) {
				break
			}
			// Transport and body-read errors are transient, like Polly's HttpRequestException/HttpIOException.
			continue
		}
		// Like Polly's HandleTransientHttpError: retry 5xx and 408, but once retries run out the
		// last answer is the result.
		if (a.resp.StatusCode >= 500 || a.resp.StatusCode == 408) && attempt < retries {
			continue
		}
		break
	}

	if lastErr != nil {
		if !s.cfg.DisableLogsForErrors {
			s.logger.Warn("HTTP request failed", "error", lastErr, "url", req.URL)
		}
		resp := models.FailedHTTPResponse(fmt.Sprintf("Http Request Error: %v", lastErr))
		resp.FailureKind = classifyRequestError(lastErr)
		if req.Public {
			resp.FailureKind, resp.Info = publicFailure(lastErr)
		}
		return resp
	}

	return s.buildResponse(req, a, wantsBody, wantsBodyOnError, wantsBodyHash, generatedRandomBytesSha256)
}

func (s *HTTPService) timeoutResponse(req *models.HTTPRequest, timeout int) *models.HTTPResponse {
	if !s.cfg.DisableLogsForErrors {
		s.logger.Warn("HTTP request timed out", "url", req.URL, "timeoutMs", timeout)
	}
	return models.TimeoutHTTPResponse(fmt.Sprintf("Timeout of %d :(", timeout))
}

// doAttempt sends one request and reads its body. The body is only buffered (and capped at
// maxBodySize) when the caller needs it; otherwise it is drained with no cap, like the C# worker.
func (s *HTTPService) doAttempt(ctx context.Context, req *models.HTTPRequest, bodyBytes []byte, wantsBody, wantsBodyOnError, wantsBodyHash bool) (*httpAttempt, error) {
	var dnsTime atomic.Int64
	rec := &phaseRecorder{}

	resp, err := s.doRequest(ctx, req, bodyBytes, &dnsTime, rec)
	if err != nil {
		// A request that was given a connection did not fail in its own handshake, whatever a dial
		// it left behind is doing.
		if t := rec.snapshot(); t.gotConn.IsZero() && !t.tlsStart.IsZero() && (t.tlsDone.IsZero() || t.tlsFailed) {
			err = &tlsHandshakeError{err}
		}
		return nil, err
	}
	defer resp.Body.Close()

	a := &httpAttempt{resp: resp}
	isSuccess := resp.StatusCode >= 200 && resp.StatusCode < 300
	if req.Public {
		// One byte past the cap tells a body that ends there from one that goes on
		n, err := io.Copy(io.Discard, io.LimitReader(resp.Body, publicMaxBody+1))
		a.bytes = min(n, publicMaxBody)
		switch {
		case n > publicMaxBody:
			a.bodyCut = "size"
		case err != nil && ctx.Err() != nil:
			a.bodyCut = "time" // the status and headers are still an answer, e.g. for an event stream
		case err != nil:
			a.bodyCut = "error" // it broke off; what was read still has to be counted
		}
	} else if wantsBody || wantsBodyHash || (wantsBodyOnError && !isSuccess) {
		body, err := io.ReadAll(io.LimitReader(resp.Body, maxBodySize+1))
		if err != nil {
			return nil, err
		}
		if len(body) > maxBodySize {
			a.tooLarge = true
		} else {
			a.body = body
		}
	} else if _, err := io.Copy(io.Discard, resp.Body); err != nil {
		return nil, err
	}

	end := time.Now()
	rec.set(func(t *httpPhaseTimings) { t.bodyReadDone = end })
	a.timings = rec.snapshot()
	// Like the C# stopwatch around SendAsync: from handing the request to the client until the
	// body is read, so building the request (e.g. a random body) is not counted.
	a.elapsed = end.Sub(a.timings.sent)
	a.dns = time.Duration(dnsTime.Load())
	if got := a.timings.gotConn; !got.IsZero() {
		// Only what this request's own dial had done by the time it got a connection was on its
		// path: a lookup, connect or handshake that finished later belongs to an abandoned dial,
		// so it is neither subtracted nor reported. (HTTP/3 has no GotConn and keeps dnsTime.)
		a.dns = a.timings.dnsAtGotConn
		if a.timings.connectDone.IsZero() || a.timings.connectDone.After(got) {
			a.timings.connectStart, a.timings.connectDone = time.Time{}, time.Time{}
		}
		if a.timings.tlsDone.IsZero() || a.timings.tlsDone.After(got) {
			a.timings.tlsStart, a.timings.tlsDone = time.Time{}, time.Time{}
		}
	}
	return a, nil
}

func (s *HTTPService) buildResponse(req *models.HTTPRequest, a *httpAttempt, wantsBody, wantsBodyOnError, wantsBodyHash bool, generatedRandomBytesSha256 string) *models.HTTPResponse {
	resp := a.resp
	isSuccess := resp.StatusCode >= 200 && resp.StatusCode < 300

	// Go's client consumes these HTTP/1.x hop-by-hop headers; the C# worker reports them as sent.
	if resp.ProtoMajor == 1 {
		if resp.Close && resp.Header.Get("Connection") == "" {
			resp.Header.Set("Connection", "close")
		}
		if len(resp.TransferEncoding) > 0 && resp.Header.Get("Transfer-Encoding") == "" {
			resp.Header.Set("Transfer-Encoding", strings.Join(resp.TransferEncoding, ","))
		}
	}

	// ResponseTimeMs is the attempt that produced this answer, DNS excluded.
	latencyMs := math.Round(ms(a.elapsed-a.dns)*1000) / 1000

	body := a.body
	if body != nil && (req.DisableAutoDecompression == nil || !*req.DisableAutoDecompression) {
		body = s.decompressResponse(resp.Header, body)
		if body == nil {
			a.tooLarge = true
		}
	}
	if a.tooLarge {
		return s.bodyTooLarge(req, resp, latencyMs)
	}

	if !wantsBody && wantsBodyOnError && !isSuccess {
		wantsBody = true
	}

	result := models.NewHTTPResponse()
	result.WasSuccess = isSuccess
	result.StatusCode = resp.StatusCode
	result.Headers = s.resolveHeaders(resp.Header, isSuccess, req)
	if wantsBody {
		result.Body = string(body)
	}
	if wantsBodyHash {
		hash := sha256.Sum256(body)
		result.BodySha256 = strings.ToUpper(hex.EncodeToString(hash[:]))
	}
	if generatedRandomBytesSha256 != "" {
		result.GeneratedRandomBytesSha256 = generatedRandomBytesSha256
	}
	result.ResponseTimeMs = &latencyMs
	result.Info = phaseInfo(a.dns, a.timings)
	if req.Public {
		result.RemoteIP = a.timings.remoteAddr
		result.Protocol = resp.Proto
		result.Timings = httpTimings(a.dns, a.timings)
		result.BytesRead = a.bytes
		result.BodyCut = a.bodyCut
	}

	if s.cfg.EnableLogsForAllRequests {
		s.logger.Info("HTTP request completed",
			"url", req.URL,
			"statusCode", resp.StatusCode,
			"responseTimeMs", latencyMs,
			"timings", result.Info)
	}

	return result
}

func (s *HTTPService) bodyTooLarge(req *models.HTTPRequest, resp *http.Response, latencyMs float64) *models.HTTPResponse {
	if !s.cfg.DisableLogsForErrors {
		s.logger.Warn("response body too large", "url", req.URL, "statusCode", resp.StatusCode)
	}
	result := models.NewHTTPResponse()
	result.StatusCode = 502
	result.ProxyFailure = true
	result.FailureKind = models.FailureBodyTooLarge
	result.Headers = s.resolveHeaders(resp.Header, false, req)
	result.Info = "The Response Body was too large"
	result.ResponseTimeMs = &latencyMs
	return result
}

// phaseInfo is the per-phase timing breakdown reported in Info for answered requests.
func phaseInfo(dns time.Duration, t httpPhaseTimings) string {
	var parts []string
	if dnsMs := ms(dns); dnsMs > 0 {
		parts = append(parts, fmt.Sprintf("DNS: %.3fms", dnsMs))
	}
	if !t.connectStart.IsZero() && !t.connectDone.IsZero() {
		parts = append(parts, fmt.Sprintf("Connect: %.3fms", ms(t.connectDone.Sub(t.connectStart))))
	}
	if !t.tlsStart.IsZero() && !t.tlsDone.IsZero() && t.tlsStart != t.connectStart {
		// Only show SSL separately when it differs from Connect (i.e. not HTTP/3 where they're the same)
		parts = append(parts, fmt.Sprintf("SSL: %.3fms", ms(t.tlsDone.Sub(t.tlsStart))))
	}
	if !t.wroteRequest.IsZero() && !t.gotFirstByte.IsZero() {
		parts = append(parts, fmt.Sprintf("TTFB: %.3fms", ms(t.gotFirstByte.Sub(t.wroteRequest))))
	}
	if !t.gotFirstByte.IsZero() && !t.bodyReadDone.IsZero() {
		parts = append(parts, fmt.Sprintf("Body: %.3fms", ms(t.bodyReadDone.Sub(t.gotFirstByte))))
	}
	return strings.Join(parts, ", ")
}

// classifyRequestError maps a request that died before the target answered onto a FailureKind,
// like the C# worker's ClassifyRequestError.
func classifyRequestError(err error) string {
	var dnsErr *dnsResolveError
	var handshakeErr *tlsHandshakeError
	var certErr *tls.CertificateVerificationError
	var recordErr tls.RecordHeaderError
	var alertErr tls.AlertError
	var unknownAuth x509.UnknownAuthorityError
	var hostErr x509.HostnameError
	var invalidErr x509.CertificateInvalidError
	var opErr *net.OpError
	switch {
	case errors.As(err, &dnsErr):
		return models.FailureDNS
	case errors.As(err, &handshakeErr), errors.As(err, &certErr), errors.As(err, &recordErr), errors.As(err, &alertErr),
		errors.As(err, &unknownAuth), errors.As(err, &hostErr), errors.As(err, &invalidErr):
		return models.FailureTLS
	case errors.As(err, &opErr) && opErr.Op == "dial":
		return models.FailureConnect
	case errors.Is(err, io.ErrUnexpectedEOF), errors.Is(err, io.EOF),
		errors.As(err, &opErr) && (opErr.Op == "read" || opErr.Op == "write"),
		strings.Contains(err.Error(), "http2:"), strings.Contains(err.Error(), "malformed HTTP"),
		strings.Contains(err.Error(), "malformed MIME header"):
		return models.FailureProtocol
	}
	return models.FailureInternal
}

// requestBody resolves the request body once per request: Body, then Base64Body overrides, then
// RandomBytesBody overrides (seeded like the C# worker's System.Random).
func requestBody(req *models.HTTPRequest) ([]byte, error) {
	bodyBytes := req.Body
	if req.Base64Body != "" {
		decoded, err := base64.StdEncoding.DecodeString(req.Base64Body)
		if err != nil {
			return nil, fmt.Errorf("invalid base64 body: %w", err)
		}
		bodyBytes = decoded
	}
	if req.RandomBytesBody != nil {
		if *req.RandomBytesBody < 0 || *req.RandomBytesBody > maxRandomBytesBody {
			return nil, fmt.Errorf("invalid RandomBytesBody: %d (0-%d)", *req.RandomBytesBody, maxRandomBytesBody)
		}
		seed := int32(time.Now().UnixNano())
		if req.RandomSeed != nil {
			seed = int32(*req.RandomSeed)
		}
		bodyBytes = make([]byte, *req.RandomBytesBody)
		NewCSharpRandom(seed).NextBytes(bodyBytes)
	}
	return bodyBytes, nil
}

// prepareHTTPRequest builds the *http.Request (method, body, headers) from models.HTTPRequest.
// It does not set transport or proto version — callers handle those.
func (s *HTTPService) prepareHTTPRequest(ctx context.Context, req *models.HTTPRequest, bodyBytes []byte) (*http.Request, error) {
	method := "GET"
	if req.Method != nil {
		method = req.Method.String()
	}

	var body io.Reader
	if len(bodyBytes) > 0 {
		body = bytes.NewReader(bodyBytes)
	}

	httpReq, err := http.NewRequestWithContext(ctx, method, req.URL, body)
	if err != nil {
		return nil, &requestBuildError{err}
	}

	// Explicitly set ContentLength and GetBody to prevent chunked encoding
	if len(bodyBytes) > 0 {
		httpReq.ContentLength = int64(len(bodyBytes))
		httpReq.GetBody = func() (io.ReadCloser, error) {
			return io.NopCloser(bytes.NewReader(bodyBytes)), nil
		}
	}

	if req.ContentType != "" && len(bodyBytes) > 0 {
		if !httpguts.ValidHeaderFieldValue(req.ContentType) {
			return nil, &requestBuildError{fmt.Errorf("invalid ContentType %q", req.ContentType)}
		}
		httpReq.Header.Set("Content-Type", req.ContentType)
	}
	for k, v := range req.Headers {
		if strings.EqualFold(k, "host") {
			if !httpguts.ValidHostHeader(v) {
				return nil, &requestBuildError{fmt.Errorf("invalid Host header %q", v)}
			}
			httpReq.Host = v
			continue
		}
		if strings.EqualFold(k, "accept-encoding") && (req.DisableAutoDecompression == nil || !*req.DisableAutoDecompression) {
			continue
		}
		if !httpguts.ValidHeaderFieldName(k) || !httpguts.ValidHeaderFieldValue(v) {
			return nil, &requestBuildError{fmt.Errorf("invalid request header %q", k)}
		}
		httpReq.Header.Set(k, v)
	}

	// Add worker headers (like C# version)
	if httpReq.Header.Get("X-Action-Delay-API-Worker-Version") == "" {
		httpReq.Header.Set("X-Action-Delay-API-Worker-Version", WorkerVersion)
	}
	if httpReq.Header.Get("Worker") == "" {
		httpReq.Header.Set("Worker", s.location)
	}

	if req.DisableAutoDecompression == nil || !*req.DisableAutoDecompression {
		existing := strings.ToLower(strings.Join(httpReq.Header.Values("Accept-Encoding"), ","))
		var add []string
		for _, enc := range []string{"gzip", "br", "zstd"} {
			if !strings.Contains(existing, enc) {
				add = append(add, enc)
			}
		}
		if len(add) > 0 {
			httpReq.Header.Add("Accept-Encoding", strings.Join(add, ", "))
		}
	}

	return httpReq, nil
}

func (s *HTTPService) doRequest(ctx context.Context, req *models.HTTPRequest, bodyBytes []byte, dnsTime *atomic.Int64, rec *phaseRecorder) (*http.Response, error) {
	// Intercept HTTP/3 — uses a separate QUIC-based transport path
	if req.HttpType != nil && *req.HttpType == 3 {
		return s.doRequestHTTP3(ctx, req, bodyBytes, dnsTime, rec)
	}

	httpReq, err := s.prepareHTTPRequest(ctx, req, bodyBytes)
	if err != nil {
		return nil, err
	}

	// Attach httptrace for per-phase timing
	stamp := func(f func(*httpPhaseTimings, time.Time)) {
		now := time.Now()
		rec.set(func(t *httpPhaseTimings) { f(t, now) })
	}
	trace := &httptrace.ClientTrace{
		ConnectStart: func(_, _ string) { stamp(func(t *httpPhaseTimings, n time.Time) { t.connectStart = n }) },
		ConnectDone:  func(_, _ string, _ error) { stamp(func(t *httpPhaseTimings, n time.Time) { t.connectDone = n }) },
		TLSHandshakeStart: func() {
			stamp(func(t *httpPhaseTimings, n time.Time) { t.tlsStart = n })
		},
		TLSHandshakeDone: func(_ tls.ConnectionState, err error) {
			stamp(func(t *httpPhaseTimings, n time.Time) { t.tlsDone, t.tlsFailed = n, err != nil })
		},
		WroteRequest: func(_ httptrace.WroteRequestInfo) {
			stamp(func(t *httpPhaseTimings, n time.Time) { t.wroteRequest = n })
		},
		GotFirstResponseByte: func() {
			stamp(func(t *httpPhaseTimings, n time.Time) { t.gotFirstByte = n })
		},
		GotConn: func(info httptrace.GotConnInfo) {
			metricsHost, remote := httpReq.URL.Hostname(), ""
			if req.Public {
				metricsHost = publicMetricsHost
				remote, _, _ = net.SplitHostPort(info.Conn.RemoteAddr().String())
			}
			metrics.HTTPConn(metricsHost, info.Reused)
			stamp(func(t *httpPhaseTimings, n time.Time) {
				t.gotConn, t.dnsAtGotConn, t.remoteAddr = n, time.Duration(dnsTime.Load()), remote
			})
		},
	}
	ctx = httptrace.WithClientTrace(ctx, trace)

	if req.EnableConnectionReuse == nil || !*req.EnableConnectionReuse {
		httpReq.Close = true
	}

	// Use shared transport for connection reuse, or create new one
	var transport http.RoundTripper
	var perRequest *http.Transport
	if req.EnableConnectionReuse != nil && *req.EnableConnectionReuse {
		transport = s.reuseTransport(req)
		ctx = context.WithValue(ctx, reuseDialOptionsKey{}, reuseDialOptions{
			netType:                 req.NetType,
			dnsResolveOverride:      req.DNSResolveOverride,
			customDNSServerOverride: req.CustomDNSServerOverride,
			dnsTime:                 dnsTime,
		})
	} else {
		perRequest = s.createTransport(req, dnsTime)
		transport = perRequest
	}
	httpReq = httpReq.WithContext(ctx)

	client := &http.Client{
		Transport: transport,
		Timeout:   0, // Use context timeout
		CheckRedirect: func(req *http.Request, via []*http.Request) error {
			return http.ErrUseLastResponse // Don't follow redirects
		},
	}

	rec.set(func(t *httpPhaseTimings) { t.sent = time.Now() })
	resp, err := client.Do(httpReq)
	if perRequest != nil {
		closeIdle := func() error { perRequest.CloseIdleConnections(); return nil }
		if err != nil {
			_ = closeIdle()
			return nil, err
		}
		// Done with this connection once the body is read; don't leave it idling.
		resp.Body = &closeAfterBody{ReadCloser: resp.Body, after: closeIdle}
	}
	return resp, err
}

// doRequestHTTP3 performs an HTTP/3 request using quic-go.
// DNS is resolved manually to support DNSResolveOverride and NetType preferences.
// When EnableConnectionReuse=true, a persistent http3.Transport is used (QUIC connection cached
// per-hostname). When false, a new Transport is created and closed after each request.
func (s *HTTPService) doRequestHTTP3(ctx context.Context, req *models.HTTPRequest, bodyBytes []byte, dnsTime *atomic.Int64, rec *phaseRecorder) (*http.Response, error) {
	parsedURL, err := url.Parse(req.URL)
	if err != nil {
		return nil, fmt.Errorf("invalid URL: %w", err)
	}
	host := parsedURL.Hostname()
	port := parsedURL.Port()
	if port == "" {
		port = "443"
	}

	resolveHost := host
	if req.DNSResolveOverride != "" {
		resolveHost = req.DNSResolveOverride
	}

	httpReq, err := s.prepareHTTPRequest(ctx, req, bodyBytes)
	if err != nil {
		return nil, err
	}

	var transport http.RoundTripper
	var closeTransport func() error // per-request transport, closed once the body is done

	if req.EnableConnectionReuse != nil && *req.EnableConnectionReuse {
		// Shared transport: pass per-request dial options through context.
		// DNS resolution and QUIC connect happen inside the shared Dial func on new connections;
		// on cache hits the Dial func is not called and Connect/SSL phases will be absent from Info.
		opts := reuseDialOptions{
			netType:                 req.NetType,
			dnsResolveOverride:      resolveHost,
			customDNSServerOverride: req.CustomDNSServerOverride,
			dnsTime:                 dnsTime,
			sniHost:                 host,
		}
		ctx = context.WithValue(ctx, reuseHTTP3DialOptionsKey{}, opts)
		httpReq = httpReq.WithContext(ctx)
		transport = s.reuseHTTP3Transport(req)
	} else {
		// Non-reuse: a fresh Transport per request, resolving inside the dial like the TCP path so
		// DNS time falls inside the measured window that it is subtracted from.
		// QUIC merges TCP connect + TLS into one handshake; connectStart/Done and
		// tlsStart/Done are set to the same timestamps to reflect this.
		rt := &http3.Transport{
			TLSClientConfig: &tls.Config{
				ServerName:         host,
				InsecureSkipVerify: false,
			},
			DisableCompression: true,
			Dial: func(dialCtx context.Context, addr string, tlsCfg *tls.Config, cfg *quic.Config) (*quic.Conn, error) {
				_, p, _ := net.SplitHostPort(addr)
				if p == "" {
					p = port
				}
				resolvedIPs, err := resolveDialIPs(dialCtx, resolveHost, req.NetType, req.CustomDNSServerOverride, dnsTime)
				if err != nil {
					return nil, err
				}
				return dialQUIC(dialCtx, resolvedIPs, p, tlsCfg, cfg, func(start, done time.Time) {
					rec.set(func(t *httpPhaseTimings) {
						t.connectStart, t.tlsStart = start, start
						t.connectDone, t.tlsDone = done, done
					})
				})
			},
		}
		transport = rt
		closeTransport = rt.Close
	}

	client := &http.Client{
		Transport: transport,
		CheckRedirect: func(r *http.Request, via []*http.Request) error {
			return http.ErrUseLastResponse
		},
	}

	rec.set(func(t *httpPhaseTimings) { t.sent = time.Now() })
	resp, err := client.Do(httpReq)
	if err != nil {
		if closeTransport != nil {
			_ = closeTransport()
		}
		return nil, err
	}
	if closeTransport != nil {
		// Closing the transport closes its QUIC connection, so it must outlive the body read.
		resp.Body = &closeAfterBody{ReadCloser: resp.Body, after: closeTransport}
	}
	// Response headers received. Use connectDone as the request-sent proxy so TTFB runs from the
	// end of the QUIC handshake to the response headers instead of overlapping the Connect phase.
	now := time.Now()
	rec.set(func(t *httpPhaseTimings) {
		t.gotFirstByte = now
		if !t.connectDone.IsZero() {
			t.wroteRequest = t.connectDone
		}
	})

	return resp, nil
}

// closeAfterBody runs after once the response body is closed.
type closeAfterBody struct {
	io.ReadCloser
	after func() error
}

func (c *closeAfterBody) Close() error {
	err := c.ReadCloser.Close()
	_ = c.after()
	return err
}

// createTransport builds a transport for one request without connection reuse: a new TCP
// connection and a full TLS handshake (no session cache) every time.
func (s *HTTPService) createTransport(req *models.HTTPRequest, dnsTime *atomic.Int64) *http.Transport {
	t := &http.Transport{
		DialContext: newResolvingDialer(func(context.Context) reuseDialOptions {
			return reuseDialOptions{
				netType:                 req.NetType,
				dnsResolveOverride:      req.DNSResolveOverride,
				customDNSServerOverride: req.CustomDNSServerOverride,
				dnsTime:                 dnsTime,
				public:                  req.Public,
				blockedTargets:          req.BlockedTargets,
			}
		}),
		TLSClientConfig:    &tls.Config{},
		Protocols:          httpProtocols(req.HttpType),
		DisableCompression: true, // We handle decompression ourselves
		MaxIdleConns:       1,    // No reuse for this transport
		IdleConnTimeout:    1 * time.Second,
	}
	if req.Public {
		t.TLSHandshakeTimeout = publicTimeoutMs * time.Millisecond
		t.MaxResponseHeaderBytes = publicMaxHeader
		t.TLSClientConfig.RootCAs = publicRoots
		t.HTTP2 = publicHTTP2()
	}
	return t
}

// decompressResponse undoes the outermost Content-Encoding like the C# worker: the returned
// headers keep only the encodings still applied and record what was undone in x-adp-original-*.
// It returns nil when the body would decompress past maxDecompressedSize.
func (s *HTTPService) decompressResponse(h http.Header, body []byte) []byte {
	var encodings []string
	for _, v := range h.Values("Content-Encoding") {
		for _, e := range strings.Split(v, ",") {
			if e = strings.TrimSpace(e); e != "" {
				encodings = append(encodings, e)
			}
		}
	}
	if len(encodings) == 0 {
		return body
	}
	last := encodings[len(encodings)-1]
	decompressed, ok := s.decompressBody(body, last)
	if !ok {
		return body
	}
	if decompressed == nil {
		return nil
	}
	if len(encodings) > 1 {
		h.Set("Content-Encoding", strings.Join(encodings[:len(encodings)-1], ","))
	} else {
		h.Del("Content-Encoding")
	}
	h.Set("x-adp-original-content-encoding", last)
	if cl := h.Get("Content-Length"); cl != "" {
		h.Set("x-adp-original-content-length", cl)
		h.Del("Content-Length")
	}
	return decompressed
}

func (s *HTTPService) decompressBody(body []byte, encoding string) ([]byte, bool) {
	switch strings.ToLower(encoding) {
	case "gzip":
		reader, err := gzip.NewReader(bytes.NewReader(body))
		if err != nil {
			if !s.cfg.DisableLogsForErrors {
				s.logger.Warn("gzip decompression failed", "error", err)
			}
			return body, false
		}
		defer reader.Close()
		decompressed, err := readCapped(reader)
		if err != nil {
			if !s.cfg.DisableLogsForErrors {
				s.logger.Warn("gzip decompression failed", "error", err)
			}
			return body, false
		}
		return decompressed, true
	case "br":
		decompressed, err := readCapped(brotli.NewReader(bytes.NewReader(body)))
		if err != nil {
			if !s.cfg.DisableLogsForErrors {
				s.logger.Warn("brotli decompression failed", "error", err)
			}
			return body, false
		}
		return decompressed, true
	case "zstd":
		dec, err := zstd.NewReader(bytes.NewReader(body), zstd.WithDecoderMaxMemory(maxDecompressedSize),
			zstd.WithDecoderConcurrency(1), zstd.WithDecoderLowmem(true))
		if err != nil {
			if !s.cfg.DisableLogsForErrors {
				s.logger.Warn("zstd decompressor init failed", "error", err)
			}
			return body, false
		}
		defer dec.Close()
		decompressed, err := readCapped(dec)
		if err != nil {
			if !s.cfg.DisableLogsForErrors {
				s.logger.Warn("zstd decompression failed", "error", err, "bytes", len(body))
			}
			return body, false
		}
		return decompressed, true
	default:
		return body, false
	}
}

// readCapped reads a decompressing reader; a result past maxDecompressedSize comes back as nil.
func readCapped(r io.Reader) ([]byte, error) {
	b, err := io.ReadAll(io.LimitReader(r, maxDecompressedSize+1))
	if err != nil {
		return nil, err
	}
	if len(b) > maxDecompressedSize {
		return nil, nil
	}
	return b, nil
}

func (s *HTTPService) resolveHeaders(headers http.Header, isSuccess bool, req *models.HTTPRequest) map[string]string {
	result := make(map[string]string)
	for k, v := range headers {
		result[dotnetHeaderName(k)] = strings.Join(v, ",")
	}

	// If no header filtering configured, return all
	if req.NoResponseHeaders == nil && req.ResponseHeaders == nil && req.AlwaysAllResponseHeadersOnNonSuccess == nil {
		return result
	}

	// Return all headers on non-success if configured
	if req.AlwaysAllResponseHeadersOnNonSuccess != nil && *req.AlwaysAllResponseHeadersOnNonSuccess && !isSuccess {
		return result
	}

	// Filter to specific headers if configured
	if len(req.ResponseHeaders) > 0 {
		allowed := make(map[string]bool)
		for _, h := range req.ResponseHeaders {
			allowed[strings.ToLower(h)] = true
		}
		filtered := make(map[string]string)
		for k, v := range result {
			if allowed[strings.ToLower(k)] {
				filtered[k] = v
			}
		}
		return filtered
	}

	// Return no headers if configured
	if req.NoResponseHeaders != nil && *req.NoResponseHeaders {
		return make(map[string]string)
	}

	return result
}
