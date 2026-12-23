// testsrv is the local HTTP target for the worker e2e comparison.
package main

import (
	"bytes"
	"compress/gzip"
	"crypto/sha256"
	"encoding/hex"
	"io"
	"log"
	"net/http"
	"strconv"
	"sync"
	"time"

	"github.com/quic-go/quic-go/http3"
)

var (
	mu     sync.Mutex
	counts = map[string]int{}
)

func atoi(r *http.Request, key string, def int) int {
	if v, err := strconv.Atoi(r.URL.Query().Get(key)); err == nil {
		return v
	}
	return def
}

// deterministic is the binary body /binary serves; the driver computes the same bytes.
func deterministic(n int) []byte {
	b := make([]byte, n)
	for i := range b {
		b[i] = byte(i*7 + 3)
	}
	return b
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("/proto", func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte(r.Proto)) })
	mux.HandleFunc("/tlsinfo", func(w http.ResponseWriter, r *http.Request) {
		resumed := r.TLS != nil && r.TLS.DidResume
		_, _ = w.Write([]byte(r.RemoteAddr + " resumed=" + strconv.FormatBool(resumed)))
	})
	mux.HandleFunc("/reset", func(w http.ResponseWriter, r *http.Request) {
		// Promise a body, send part of it, then drop the connection.
		w.Header().Set("Content-Length", "1000")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("partial"))
		w.(http.Flusher).Flush()
		conn, _, err := http.NewResponseController(w).Hijack()
		if err == nil {
			_ = conn.Close()
		}
	})
	mux.HandleFunc("/ok", func(w http.ResponseWriter, r *http.Request) { _, _ = w.Write([]byte("ok")) })
	mux.HandleFunc("/delay", func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(time.Duration(atoi(r, "ms", 0)) * time.Millisecond)
		_, _ = w.Write([]byte("ok"))
	})
	mux.HandleFunc("/slowbody", func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte("head-"))
		w.(http.Flusher).Flush()
		time.Sleep(time.Duration(atoi(r, "ms", 0)) * time.Millisecond)
		_, _ = w.Write([]byte("tail"))
	})
	mux.HandleFunc("/status", func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(time.Duration(atoi(r, "delay", 0)) * time.Millisecond)
		w.WriteHeader(atoi(r, "code", 200))
		_, _ = w.Write([]byte("status body"))
	})
	mux.HandleFunc("/flaky", func(w http.ResponseWriter, r *http.Request) {
		key := r.URL.Query().Get("key")
		mu.Lock()
		counts[key]++
		n := counts[key]
		mu.Unlock()
		if n <= atoi(r, "fails", 2) {
			w.WriteHeader(http.StatusServiceUnavailable)
			return
		}
		time.Sleep(time.Duration(atoi(r, "ms", 0)) * time.Millisecond)
		_, _ = w.Write([]byte("recovered"))
	})
	mux.HandleFunc("/big", func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write(bytes.Repeat([]byte("a"), atoi(r, "mb", 11)<<20))
	})
	mux.HandleFunc("/gzip", func(w http.ResponseWriter, r *http.Request) {
		var buf bytes.Buffer
		zw := gzip.NewWriter(&buf)
		_, _ = zw.Write([]byte("hello gzip"))
		_ = zw.Close()
		w.Header().Set("Content-Encoding", "gzip")
		w.Header().Set("Content-Length", strconv.Itoa(buf.Len()))
		_, _ = w.Write(buf.Bytes())
	})
	mux.HandleFunc("/binary", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/octet-stream")
		_, _ = w.Write(deterministic(atoi(r, "n", 4096)))
	})
	mux.HandleFunc("/headers", func(w http.ResponseWriter, r *http.Request) {
		w.Header()["colo"] = []string{"TEST"}
		w.Header()["CF-RAY"] = []string{"abc-TEST"}
		w.Header()["x-custom-thing"] = []string{"1"}
		w.Header().Set("Cache-Control", "max-age=0, private")
		w.Header().Set("Vary", "Accept-Encoding, Origin")
		w.Header().Set("ETag", `"v1"`)
		_, _ = w.Write([]byte("headers"))
	})
	mux.HandleFunc("/redirect", func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "/ok", http.StatusFound)
	})
	mux.HandleFunc("/echo", func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		sum := sha256.Sum256(b)
		w.Header().Set("x-req-worker", r.Header.Get("Worker"))
		w.Header().Set("x-req-accept-encoding", r.Header.Get("Accept-Encoding"))
		w.Header().Set("x-req-connection", r.Header.Get("Connection"))
		_, _ = w.Write([]byte(r.Method + " " + strconv.Itoa(len(b)) + " " + hex.EncodeToString(sum[:])))
	})
	// Hostile answers for public probes (see ../public). /sent?key= says how much one got out.
	mux.HandleFunc("/endless", func(w http.ResponseWriter, r *http.Request) {
		if v := r.URL.Query().Get("length"); v != "" {
			w.Header().Set("Content-Length", v)
		}
		chunk, gap := make([]byte, atoi(r, "chunk", 32<<10)), time.Duration(atoi(r, "gap", 0))*time.Millisecond
		for {
			n, err := w.Write(chunk)
			mu.Lock()
			counts["sent "+r.URL.Query().Get("key")] += n
			mu.Unlock()
			if err != nil {
				return
			}
			if gap > 0 {
				w.(http.Flusher).Flush()
				time.Sleep(gap)
			}
		}
	})
	mux.HandleFunc("/sent", func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		w.Header().Set("X-Sent", strconv.Itoa(counts["sent "+r.URL.Query().Get("key")]))
	})
	mux.HandleFunc("/gzipbomb", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Encoding", "gzip")
		zw := gzip.NewWriter(w)
		zero := make([]byte, 1<<20)
		for range atoi(r, "mb", 500) {
			_, _ = zw.Write(zero)
		}
		_ = zw.Close()
	})
	mux.HandleFunc("/bigheaders", func(w http.ResponseWriter, r *http.Request) {
		for i := range atoi(r, "kb", 200) {
			w.Header().Set("X-Big-"+strconv.Itoa(i), string(bytes.Repeat([]byte("a"), 1000)))
		}
	})
	go func() { log.Fatal(http.ListenAndServe(":80", mux)) }() // the ports public probes may use
	go func() { log.Fatal(http.ListenAndServeTLS(":443", "/certs/leaf.crt", "/certs/leaf.key", mux)) }()
	go func() {
		log.Fatal(http.ListenAndServeTLS(":8443", "/certs/leaf.crt", "/certs/leaf.key", mux))
	}()
	go func() {
		log.Fatal((&http3.Server{Addr: ":8443", Handler: mux}).ListenAndServeTLS("/certs/leaf.crt", "/certs/leaf.key"))
	}()
	log.Printf("testsrv listening on :8080 and :8443 (TLS h2 + h3)")
	log.Fatal(http.ListenAndServe(":8080", mux))
}
