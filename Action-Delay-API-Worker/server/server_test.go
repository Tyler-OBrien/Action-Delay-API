package server

import (
	"context"
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/json"
	"io"
	"log/slog"
	"math/big"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"software.sslmate.com/src/go-pkcs12"

	"action-delay-api-worker/config"
)

// writePFX writes a self-signed cert as a PBES2/AES-256 .pfx, the format of the fleet's
// myCertificate.pfx (and what current .NET/OpenSSL produce).
func writePFX(t *testing.T, password string) string {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	tmpl := &x509.Certificate{
		SerialNumber: big.NewInt(1),
		Subject:      pkix.Name{CommonName: "worker.example.com"},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(time.Hour),
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	cert, _ := x509.ParseCertificate(der)
	pfx, err := pkcs12.Modern.Encode(key, cert, nil, password)
	if err != nil {
		t.Fatal(err)
	}
	p := filepath.Join(t.TempDir(), "myCertificate.pfx")
	if err := os.WriteFile(p, pfx, 0o600); err != nil {
		t.Fatal(err)
	}
	return p
}

func freePort(t *testing.T) string {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	return ln.Addr().String()
}

func newTestServer(endpoints ...config.Endpoint) *Server {
	cfg := &config.Config{Location: "TEST", HttpRequestSecret: "secret", Endpoints: endpoints}
	return New(cfg, slog.New(slog.NewTextHandler(io.Discard, nil)), nil)
}

// proxyInfo posts to /http with a wrong secret: answered by the handler without touching the worker.
func proxyInfo(t *testing.T, client *http.Client, url string) (info string, protoMajor int) {
	t.Helper()
	req, _ := http.NewRequest(http.MethodPost, url+"/http", strings.NewReader("body"))
	req.Header.Set("Action-Delay-Proxy-Secret", "wrong")
	var resp *http.Response
	var err error
	for i := 0; i < 50; i++ { // the listeners are open before Run serves; give the goroutines a moment
		if resp, err = client.Do(req); err == nil {
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	if err != nil {
		t.Fatalf("POST %s: %v", url, err)
	}
	defer resp.Body.Close()
	var body struct{ Info string }
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		t.Fatalf("decode %s: %v", url, err)
	}
	return body.Info, resp.ProtoMajor
}

func TestRun_ServesEveryEndpointWithTLSFromPFX(t *testing.T) {
	httpAddr, httpsAddr, otherAddr := freePort(t), freePort(t), freePort(t)
	s := newTestServer(
		config.Endpoint{Name: "Http", URL: "http://" + httpAddr},
		config.Endpoint{Name: "Https", URL: "https://" + httpsAddr, CertPath: writePFX(t, ""), CertPassword: ""},
		config.Endpoint{Name: "HttpPrometheus", URL: "http://" + otherAddr},
	)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- s.Run(ctx) }()

	plain := &http.Client{Timeout: 5 * time.Second}
	// Like Core's HttpQueueClient: self-signed certs over tailscale, so no verification; h2 allowed.
	tlsClient := &http.Client{Timeout: 5 * time.Second, Transport: &http.Transport{
		TLSClientConfig: &tls.Config{InsecureSkipVerify: true}, ForceAttemptHTTP2: true,
	}}

	for _, c := range []struct {
		client *http.Client
		url    string
		proto  int
	}{{plain, "http://" + httpAddr, 1}, {plain, "http://" + otherAddr, 1}, {tlsClient, "https://" + httpsAddr, 2}} {
		info, proto := proxyInfo(t, c.client, c.url)
		if info != "Invalid Proxy Secret" || proto != c.proto {
			t.Errorf("%s: info=%q HTTP/%d, want %q HTTP/%d", c.url, info, proto, "Invalid Proxy Secret", c.proto)
		}
	}

	// Plain HTTP on the https port must not work (that was the old single-listener failure mode).
	if resp, err := plain.Post("http://"+httpsAddr+"/http", "", nil); err == nil {
		resp.Body.Close()
		if resp.StatusCode != http.StatusBadRequest {
			t.Errorf("plain HTTP to the https endpoint got %d", resp.StatusCode)
		}
	}

	cancel()
	select {
	case err := <-done:
		if err != nil {
			t.Errorf("Run returned %v after shutdown", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("Run did not return after cancel")
	}
}

func TestRun_FailsUpFrontOnBadCertOrBusyPort(t *testing.T) {
	busy, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer busy.Close()
	httpAddr := freePort(t)

	cases := map[string]config.Endpoint{
		"missing cert":   {Name: "Https", URL: "https://" + freePort(t), CertPath: filepath.Join(t.TempDir(), "nope.pfx")},
		"wrong password": {Name: "Https", URL: "https://" + freePort(t), CertPath: writePFX(t, "right"), CertPassword: "wrong"},
		"no cert path":   {Name: "Https", URL: "https://" + freePort(t)},
		"busy port":      {Name: "Http2", URL: "http://" + busy.Addr().String()},
	}
	for name, bad := range cases {
		s := newTestServer(config.Endpoint{Name: "Http", URL: "http://" + httpAddr}, bad)
		errc := make(chan error, 1)
		go func() { errc <- s.Run(context.Background()) }()
		select {
		case err := <-errc:
			if err == nil || !strings.Contains(err.Error(), bad.Name) {
				t.Errorf("%s: Run error = %v, want one naming endpoint %s", name, err, bad.Name)
			}
		case <-time.After(5 * time.Second):
			t.Fatalf("%s: Run kept going with a broken endpoint", name)
		}
		// The good endpoint opened before the bad one must have been released.
		ln, err := net.Listen("tcp", httpAddr)
		if err != nil {
			t.Fatalf("%s: %s still held after the failed Run: %v", name, httpAddr, err)
		}
		ln.Close()
	}
}
