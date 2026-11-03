package services

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/x509"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"action-delay-api-worker/config"
	"action-delay-api-worker/models"
)

func newParityHTTPService() *HTTPService {
	return NewHTTPService(&config.Config{Location: "test", DisableLogsForErrors: true}, slog.New(slog.DiscardHandler))
}

func perform(svc *HTTPService, req *models.HTTPRequest) (*models.HTTPResponse, time.Duration) {
	start := time.Now()
	resp := svc.PerformRequestWithTiming(context.Background(), req)
	return resp, time.Since(start)
}

func respMs(r *models.HTTPResponse) float64 {
	if r.ResponseTimeMs == nil {
		return -1
	}
	return *r.ResponseTimeMs
}

// ---- Retries ----

// C#: Polly's HandleTransientHttpError retries 5xx and 408, then succeeds on the first good answer.
func TestHTTPParity_RetriesTransientThenSucceeds(t *testing.T) {
	for _, code := range []int{500, 502, 503, 504, 408} {
		t.Run(strconv.Itoa(code), func(t *testing.T) {
			var hits atomic.Int32
			ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if hits.Add(1) <= 2 {
					w.WriteHeader(code)
					return
				}
				_, _ = w.Write([]byte("ok"))
			}))
			defer ts.Close()

			resp, _ := perform(newParityHTTPService(), &models.HTTPRequest{URL: ts.URL, RetriesCount: intp(6)})

			p := newParity(t, "")
			p.eq("attempts", hits.Load(), 3)
			p.eq("StatusCode", resp.StatusCode, 200)
			p.eq("Body", resp.Body, "ok")
			p.done()
		})
	}
}

// C#: other 4xx (including 429) are answers, not transient errors - one attempt, status passed through.
func TestHTTPParity_ClientErrorsNotRetried(t *testing.T) {
	for _, code := range []int{400, 403, 404, 429} {
		t.Run(strconv.Itoa(code), func(t *testing.T) {
			var hits atomic.Int32
			ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				hits.Add(1)
				w.WriteHeader(code)
			}))
			defer ts.Close()

			resp, _ := perform(newParityHTTPService(), &models.HTTPRequest{URL: ts.URL, RetriesCount: intp(6)})

			p := newParity(t, "")
			p.eq("attempts", hits.Load(), 1)
			p.eq("StatusCode", resp.StatusCode, code)
			p.eq("ProxyFailure", resp.ProxyFailure, false)
			p.done()
		})
	}
}

// C#: once retries run out Polly hands back the last response, so a target that keeps
// answering 503 is reported as a 503 from the target, not as a proxy failure.
func TestHTTPParity_Persistent5xxReportsUpstreamStatus(t *testing.T) {
	var hits atomic.Int32
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	defer ts.Close()

	resp, _ := perform(newParityHTTPService(), &models.HTTPRequest{URL: ts.URL, RetriesCount: intp(2)})

	p := newParity(t, "")
	p.eq("attempts", hits.Load(), 3)
	p.eq("StatusCode", resp.StatusCode, 503)
	p.eq("ProxyFailure", resp.ProxyFailure, false)
	p.eq("WasSuccess", resp.WasSuccess, false)
	p.done()
}

// C#: WaitAndRetryAsync(n, attempt => max(50, attempt*50) ms) - 50, 100, 150 ms between tries.
func TestHTTPParity_RetryBackoffSchedule(t *testing.T) {
	var mu sync.Mutex
	var times []time.Time
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		times = append(times, time.Now())
		mu.Unlock()
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	defer ts.Close()

	perform(newParityHTTPService(), &models.HTTPRequest{URL: ts.URL, RetriesCount: intp(3), TimeoutMs: intp(5000)})

	p := newParity(t, "")
	p.eq("attempts", len(times), 4)
	for i := 1; i < len(times); i++ {
		gap := times[i].Sub(times[i-1])
		want := time.Duration(i*50) * time.Millisecond
		p.ok(gap >= want && gap < want+40*time.Millisecond, "backoff before attempt %d = %v, C# waits %v", i+1, gap, want)
	}
	p.done()
}

// ---- Timeouts ----

// C# (2.11): a timeout is a measurement of the target - 504, ProxyFailure=false,
// FailureKind "Timeout" - because Perf jobs only record an error when ProxyFailure is false.
func TestHTTPParity_TimeoutResponseShape(t *testing.T) {
	block := make(chan struct{})
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-block:
		case <-r.Context().Done():
		}
	}))
	defer ts.Close()
	defer close(block)

	resp, _ := perform(newParityHTTPService(), &models.HTTPRequest{URL: ts.URL, TimeoutMs: intp(300)})
	m := jsonFields(t, resp)

	p := newParity(t, "")
	p.eq("StatusCode", resp.StatusCode, 504)
	p.eq("ProxyFailure", resp.ProxyFailure, false)
	p.eq("FailureKind", m["FailureKind"], "timeout")
	p.eq("Info", resp.Info, "Timeout of 300 :(")
	p.done()
}

// C#: a timed-out attempt is not retried, so the request gives up at about TimeoutMs.
func TestHTTPParity_TimeoutBoundsDuration(t *testing.T) {
	block := make(chan struct{})
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		select {
		case <-block:
		case <-r.Context().Done():
		}
	}))
	defer ts.Close()
	defer close(block)

	_, elapsed := perform(newParityHTTPService(), &models.HTTPRequest{URL: ts.URL, TimeoutMs: intp(300), RetriesCount: intp(6)})

	p := newParity(t, "")
	p.ok(elapsed >= 300*time.Millisecond && elapsed < 550*time.Millisecond, "gave up after %v, C# gives up at ~300ms", elapsed)
	p.done()
}

// Both workers: TimeoutMs bounds the whole request, retries included, so the answer reaches Core
// (which waits 30s) even when every attempt is slow. A target answering 503 after 400ms with
// TimeoutMs=1000 runs out of time on the third attempt and is reported as a timeout.
func TestHTTPParity_TimeoutBoundsRetries(t *testing.T) {
	var hits atomic.Int32
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		hits.Add(1)
		time.Sleep(400 * time.Millisecond)
		w.WriteHeader(http.StatusServiceUnavailable)
	}))
	defer ts.Close()

	resp, elapsed := perform(newParityHTTPService(), &models.HTTPRequest{URL: ts.URL, TimeoutMs: intp(1000), RetriesCount: intp(3)})

	p := newParity(t, "")
	p.eq("attempts", hits.Load(), 3)
	p.eq("StatusCode", resp.StatusCode, 504)
	p.eq("FailureKind", resp.FailureKind, "timeout")
	p.ok(elapsed < 1200*time.Millisecond, "took %v, want ~1000ms", elapsed)
	p.done()
}

// ---- Response timing ----

// Both workers include server think time in ResponseTimeMs.
func TestHTTPParity_ResponseTimeIncludesServerDelay(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(150 * time.Millisecond)
		_, _ = w.Write([]byte("ok"))
	}))
	defer ts.Close()

	resp, _ := perform(newParityHTTPService(), &models.HTTPRequest{URL: ts.URL})

	p := newParity(t, "")
	got := respMs(resp)
	p.ok(got >= 150 && got < 250, "ResponseTimeMs = %.1f, want 150-250", got)
	p.done()
}

// C# adds ReadResponseWithLimit's body-read time to the request time, so a slow body counts.
func TestHTTPParity_ResponseTimeIncludesBodyTransfer(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("head-"))
		w.(http.Flusher).Flush()
		time.Sleep(150 * time.Millisecond)
		_, _ = w.Write([]byte("tail"))
	}))
	defer ts.Close()

	resp, _ := perform(newParityHTTPService(), &models.HTTPRequest{URL: ts.URL})

	p := newParity(t, "")
	p.eq("Body", resp.Body, "head-tail")
	got := respMs(resp)
	p.ok(got >= 150 && got < 250, "ResponseTimeMs = %.1f, want 150-250", got)
	p.done()
}

// C#: HttpEventListener is created per attempt, so ResponseTimeMs covers only the attempt that
// produced the answer - failed tries and backoff sleeps are not counted.
func TestHTTPParity_ResponseTimeIsLastAttemptOnly(t *testing.T) {
	var hits atomic.Int32
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if hits.Add(1) <= 2 {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		time.Sleep(100 * time.Millisecond)
		_, _ = w.Write([]byte("ok"))
	}))
	defer ts.Close()

	resp, _ := perform(newParityHTTPService(), &models.HTTPRequest{URL: ts.URL, RetriesCount: intp(6)})

	p := newParity(t, "")
	got := respMs(resp)
	p.ok(got >= 100 && got < 160, "ResponseTimeMs = %.1f, C# gives ~100 (last attempt only)", got)
	p.done()
}

// ---- Body handling ----

// C#: bodies the caller does not need are drained to Stream.Null with no size cap; the 10 MB
// limit only applies when the body is buffered (ReturnBody, ReturnBodySha256, or an error body).
func TestHTTPParity_LargeBodyNotCappedWhenDiscarded(t *testing.T) {
	big := bytes.Repeat([]byte("a"), 11<<20)
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(big)
	}))
	defer ts.Close()

	resp, _ := perform(newParityHTTPService(), &models.HTTPRequest{URL: ts.URL, ReturnBody: boolp(false)})

	p := newParity(t, "")
	p.eq("StatusCode", resp.StatusCode, 200)
	p.eq("WasSuccess", resp.WasSuccess, true)
	p.eq("ProxyFailure", resp.ProxyFailure, false)
	p.done()
}

// C#: an over-limit body that was asked for is a 502 proxy failure with FailureKind "BodyTooLarge".
func TestHTTPParity_LargeBodyTooLargeShape(t *testing.T) {
	big := bytes.Repeat([]byte("a"), 11<<20)
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(big)
	}))
	defer ts.Close()

	resp, _ := perform(newParityHTTPService(), &models.HTTPRequest{URL: ts.URL})
	m := jsonFields(t, resp)

	p := newParity(t, "")
	p.eq("StatusCode", resp.StatusCode, 502)
	p.eq("ProxyFailure", resp.ProxyFailure, true)
	p.eq("Info", resp.Info, "The Response Body was too large")
	p.eq("FailureKind", m["FailureKind"], "body_too_large")
	p.done()
}

// C#: after undoing a Content-Encoding it drops that encoding from the returned headers and
// reports it in x-adp-original-content-encoding, so the headers describe the body returned.
func TestHTTPParity_DecompressedResponseHeaders(t *testing.T) {
	var gz bytes.Buffer
	zw := gzip.NewWriter(&gz)
	_, _ = zw.Write([]byte("hello"))
	_ = zw.Close()
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Encoding", "gzip")
		_, _ = w.Write(gz.Bytes())
	}))
	defer ts.Close()

	resp, _ := perform(newParityHTTPService(), &models.HTTPRequest{URL: ts.URL})

	p := newParity(t, "")
	p.eq("Body", resp.Body, "hello")
	p.eq("x-adp-original-content-encoding", headerCI(resp.Headers, "x-adp-original-content-encoding"), "gzip")
	p.eq("Content-Encoding", headerCI(resp.Headers, "Content-Encoding"), "")
	p.done()
}

// C#: unknown response header names keep the casing they arrived with (always lower case over
// HTTP/2). Core reads Headers["colo"] from a case-sensitive dictionary to attach colo IDs.
func TestHTTPParity_ResponseHeaderNameCasing(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header()["colo"] = []string{"ORD"}
	}))
	defer ts.Close()

	resp, _ := perform(newParityHTTPService(), &models.HTTPRequest{URL: ts.URL})

	p := newParity(t, "")
	p.eq(`Headers["colo"]`, resp.Headers["colo"], "ORD")
	p.done()
}

// ---- Request shape ----

// C#: AllowAutoRedirect=false on both handlers - the redirect itself is the answer.
func TestHTTPParity_DoesNotFollowRedirects(t *testing.T) {
	var followed atomic.Bool
	mux := http.NewServeMux()
	mux.HandleFunc("/start", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/next", http.StatusFound)
	})
	mux.HandleFunc("/next", func(w http.ResponseWriter, r *http.Request) { followed.Store(true) })
	ts := httptest.NewServer(mux)
	defer ts.Close()

	resp, _ := perform(newParityHTTPService(), &models.HTTPRequest{URL: ts.URL + "/start"})

	p := newParity(t, "")
	p.eq("StatusCode", resp.StatusCode, 302)
	p.eq("followed", followed.Load(), false)
	p.done()
}

// C#: EnableConnectionReuse unset/false sends Connection: close; true keeps the connection open.
func TestHTTPParity_ConnectionCloseUnlessReuse(t *testing.T) {
	var sawClose atomic.Bool
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		sawClose.Store(r.Close)
	}))
	defer ts.Close()
	svc := newParityHTTPService()

	p := newParity(t, "")
	perform(svc, &models.HTTPRequest{URL: ts.URL})
	p.eq("Connection: close (default)", sawClose.Load(), true)
	perform(svc, &models.HTTPRequest{URL: ts.URL, EnableConnectionReuse: boolp(true)})
	p.eq("Connection: close (reuse)", sawClose.Load(), false)
	p.done()
}

// C#: adds Worker (upper-cased location) and X-Action-Delay-API-Worker-Version unless the caller
// set them, and asks for gzip, br, zstd unless decompression is disabled.
func TestHTTPParity_WorkerHeaders(t *testing.T) {
	var got atomic.Value
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got.Store(r.Header.Clone())
	}))
	defer ts.Close()
	svc := newParityHTTPService()

	p := newParity(t, "")
	perform(svc, &models.HTTPRequest{URL: ts.URL})
	h := got.Load().(http.Header)
	p.eq("Worker", h.Get("Worker"), "TEST")
	p.ok(h.Get("X-Action-Delay-API-Worker-Version") != "", "X-Action-Delay-API-Worker-Version missing")
	for _, enc := range []string{"gzip", "br", "zstd"} {
		p.ok(strings.Contains(h.Get("Accept-Encoding"), enc), "Accept-Encoding %q lacks %s", h.Get("Accept-Encoding"), enc)
	}

	perform(svc, &models.HTTPRequest{URL: ts.URL, Headers: map[string]string{"Worker": "caller"}})
	p.eq("Worker (caller set)", got.Load().(http.Header).Get("Worker"), "caller")
	p.done()
}

// ---- HTTP version ----

func newH2TLSServer(t *testing.T) *httptest.Server {
	ts := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(r.Proto))
	}))
	ts.EnableHTTP2 = true
	ts.StartTLS()
	t.Cleanup(ts.Close)
	return ts
}

func trust(tr *http.Transport, ts *httptest.Server) {
	pool := x509.NewCertPool()
	pool.AddCert(ts.Certificate())
	tr.TLSClientConfig.RootCAs = pool
}

// C#: DefaultRequestVersion 2.0 with RequestVersionOrLower - HTTP/2 whenever the server offers it.
func TestHTTPParity_DefaultNegotiatesHTTP2_Reuse(t *testing.T) {
	ts := newH2TLSServer(t)
	svc := newParityHTTPService()
	req := &models.HTTPRequest{URL: ts.URL, EnableConnectionReuse: boolp(true)}
	trust(svc.reuseTransport(req), ts)

	resp, _ := perform(svc, req)

	p := newParity(t, "")
	p.eq("protocol", resp.Body, "HTTP/2.0")
	p.done()
}

// Same expectation for the default non-reuse path. The test drives createTransport directly
// because doRequest builds that transport internally.
func TestHTTPParity_DefaultNegotiatesHTTP2_NoReuse(t *testing.T) {
	ts := newH2TLSServer(t)
	tr := newParityHTTPService().createTransport(&models.HTTPRequest{}, nil)
	trust(tr, ts)

	resp, err := (&http.Client{Transport: tr}).Get(ts.URL)
	if err != nil {
		t.Fatalf("request: %v", err)
	}
	defer resp.Body.Close()

	p := newParity(t, "")
	p.eq("protocol", resp.Proto, "HTTP/2.0")
	p.done()
}

// C#: HttpType=1 sets request.Version=1.1, which keeps the connection on HTTP/1.1.
func TestHTTPParity_HttpType1ForcesHTTP11(t *testing.T) {
	ts := newH2TLSServer(t)
	svc := newParityHTTPService()
	req := &models.HTTPRequest{URL: ts.URL, EnableConnectionReuse: boolp(true), HttpType: intp(1)}
	trust(svc.reuseTransport(req), ts)

	resp, _ := perform(svc, req)

	p := newParity(t, "")
	p.eq("protocol", resp.Body, "HTTP/1.1")
	p.done()
}

// C#: a request that never reached the target is a 502 proxy failure, classified from
// HttpRequestError (ConnectionError -> "connect").
func TestHTTPParity_ConnectionRefusedShape(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	url := ts.URL
	ts.Close()

	resp, _ := perform(newParityHTTPService(), &models.HTTPRequest{URL: url, RetriesCount: intp(1)})

	p := newParity(t, "")
	p.eq("StatusCode", resp.StatusCode, 502)
	p.eq("ProxyFailure", resp.ProxyFailure, true)
	p.eq("FailureKind", resp.FailureKind, "connect")
	p.ok(strings.HasPrefix(resp.Info, "Http Request Error: "), "Info = %q", resp.Info)
	p.done()
}

// Both workers: reused connections are pooled per NetType/DNS override, so a request never rides a
// connection that was opened for different routing.
func TestHTTPParity_ReusePoolsSeparateRouting(t *testing.T) {
	svc := newParityHTTPService()
	v4, v6 := models.NetTypeIPv4, models.NetTypeIPv6
	a := svc.reuseTransport(&models.HTTPRequest{NetType: &v4})
	b := svc.reuseTransport(&models.HTTPRequest{NetType: &v6})
	c := svc.reuseTransport(&models.HTTPRequest{NetType: &v4, DNSResolveOverride: "example.com"})
	again := svc.reuseTransport(&models.HTTPRequest{NetType: &v4})

	p := newParity(t, "")
	p.ok(a != b, "IPv4 and IPv6 share a pool")
	p.ok(a != c, "DNSResolveOverride shares the plain pool")
	p.ok(a == again, "same routing got a new pool")
	p.done()
}

// C#: anything that kills the TLS handshake (bad certificate, reset, EOF) is SecureConnectionError -> "tls".
func TestHTTPParity_ResetDuringHandshakeIsTLS(t *testing.T) {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			buf := make([]byte, 512)
			_, _ = c.Read(buf) // read the ClientHello, then hang up
			_ = c.Close()
		}
	}()

	resp, _ := perform(newParityHTTPService(), &models.HTTPRequest{URL: "https://" + ln.Addr().String() + "/", RetriesCount: intp(0)})

	p := newParity(t, "")
	p.eq("StatusCode", resp.StatusCode, 502)
	p.eq("FailureKind", resp.FailureKind, "tls")
	p.done()
}

// connCounter counts connections a test server accepts and closes.
type connCounter struct{ opened, closed atomic.Int32 }

func (c *connCounter) track(ts *httptest.Server) {
	ts.Config.ConnState = func(_ net.Conn, state http.ConnState) {
		switch state {
		case http.StateNew:
			c.opened.Add(1)
		case http.StateClosed, http.StateHijacked:
			c.closed.Add(1)
		}
	}
}

// Keepalive on: requests share one pooled connection. Keepalive off: every request opens its own
// connection, and none is left open afterwards.
func TestHTTPParity_ConnectionPooling(t *testing.T) {
	for _, tc := range []struct {
		name       string
		reuse      bool
		wantOpened int32
	}{{"reuse", true, 1}, {"no reuse", false, 3}} {
		t.Run(tc.name, func(t *testing.T) {
			var conns connCounter
			ts := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
			conns.track(ts)
			ts.Start()
			defer ts.Close()
			svc := newParityHTTPService()

			for i := 0; i < 3; i++ {
				perform(svc, &models.HTTPRequest{URL: ts.URL, EnableConnectionReuse: boolp(tc.reuse)})
			}

			p := newParity(t, "")
			p.eq("connections opened", conns.opened.Load(), tc.wantOpened)
			if !tc.reuse {
				deadline := time.Now().Add(2 * time.Second)
				for conns.closed.Load() < 3 && time.Now().Before(deadline) {
					time.Sleep(10 * time.Millisecond)
				}
				p.eq("connections closed", conns.closed.Load(), 3)
			}
			p.done()
		})
	}
}

// Malformed values must give an answer, not crash the worker.
func TestHTTP_BadRequestValues(t *testing.T) {
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	defer ts.Close()
	svc := newParityHTTPService()

	p := newParity(t, "")
	resp, _ := perform(svc, &models.HTTPRequest{URL: ts.URL, RetriesCount: intp(-1)})
	p.eq("negative RetriesCount status", resp.StatusCode, 200)
	resp, _ = perform(svc, &models.HTTPRequest{URL: ts.URL, TimeoutMs: intp(0)})
	p.eq("TimeoutMs=0 status (default timeout)", resp.StatusCode, 200)
	resp, _ = perform(svc, &models.HTTPRequest{URL: ts.URL, Method: methodp(models.MethodPOST), RandomBytesBody: intp(-5)})
	p.eq("negative RandomBytesBody ProxyFailure", resp.ProxyFailure, true)
	p.eq("negative RandomBytesBody FailureKind", resp.FailureKind, "internal")
	p.done()
}

func methodp(m models.MethodType) *models.MethodType { return &m }

// A small compressed body must not expand without limit: past maxDecompressedSize it is a
// body_too_large failure, not a process killed for memory.
func TestHTTP_DecompressionBombCapped(t *testing.T) {
	var gz bytes.Buffer
	zw, _ := gzip.NewWriterLevel(&gz, gzip.BestCompression)
	chunk := make([]byte, 1<<20)
	for i := 0; i < 150; i++ {
		_, _ = zw.Write(chunk)
	}
	_ = zw.Close()
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Encoding", "gzip")
		_, _ = w.Write(gz.Bytes())
	}))
	defer ts.Close()

	resp, _ := perform(newParityHTTPService(), &models.HTTPRequest{URL: ts.URL})

	p := newParity(t, "")
	p.ok(gz.Len() < maxBodySize, "test body should be small compressed, got %d", gz.Len())
	p.eq("StatusCode", resp.StatusCode, 502)
	p.eq("FailureKind", resp.FailureKind, "body_too_large")
	p.done()
}

// Requests that can never be sent fail at once instead of going through the retries.
func TestHTTP_UnsendableRequestsNotRetried(t *testing.T) {
	var hits atomic.Int32
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { hits.Add(1) }))
	defer ts.Close()
	svc := newParityHTTPService()

	p := newParity(t, "")
	resp, elapsed := perform(svc, &models.HTTPRequest{URL: ts.URL, Headers: map[string]string{"X-Bad": "a\nb"}})
	p.eq("bad header ProxyFailure", resp.ProxyFailure, true)
	p.ok(elapsed < 40*time.Millisecond, "bad header took %v (retried?)", elapsed)
	resp, elapsed = perform(svc, &models.HTTPRequest{URL: "http://exa mple.com/"})
	p.eq("bad URL ProxyFailure", resp.ProxyFailure, true)
	p.ok(elapsed < 40*time.Millisecond, "bad URL took %v (retried?)", elapsed)
	resp, _ = perform(svc, &models.HTTPRequest{URL: ts.URL, Method: methodp(models.MethodPOST), RandomBytesBody: intp(maxRandomBytesBody + 1)})
	p.eq("oversized RandomBytesBody ProxyFailure", resp.ProxyFailure, true)
	p.eq("server hits", hits.Load(), 0)
	p.done()
}

// Shared pools are replaced after reusePoolLifetime (C#: PooledConnectionLifetime), so a
// long-lived reused connection picks up routing changes.
func TestHTTP_ReusePoolLifetime(t *testing.T) {
	old := reusePoolLifetime
	reusePoolLifetime = 50 * time.Millisecond
	defer func() { reusePoolLifetime = old }()

	var conns connCounter
	ts := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	conns.track(ts)
	ts.Start()
	defer ts.Close()
	svc := newParityHTTPService()
	req := func() { perform(svc, &models.HTTPRequest{URL: ts.URL, EnableConnectionReuse: boolp(true)}) }

	req()
	req()
	p := newParity(t, "")
	p.eq("connections within lifetime", conns.opened.Load(), 1)
	time.Sleep(80 * time.Millisecond)
	req()
	p.eq("connections after lifetime", conns.opened.Load(), 2)
	p.done()
}
