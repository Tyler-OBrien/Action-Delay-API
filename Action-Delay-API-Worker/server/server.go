package server

import (
	"context"
	"crypto/subtle"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"software.sslmate.com/src/go-pkcs12"

	"action-delay-api-worker/config"
	"action-delay-api-worker/models"
	"action-delay-api-worker/worker"
)

type Server struct {
	cfg    *config.Config
	logger *slog.Logger
	worker *worker.Worker
}

func New(cfg *config.Config, logger *slog.Logger, w *worker.Worker) *Server {
	return &Server{
		cfg:    cfg,
		logger: logger.With("component", "server"),
		worker: w,
	}
}

// recoverJSON answers a handler panic with the usual failure JSON instead of a dropped connection.
func (s *Server) recoverJSON(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		defer func() {
			if rec := recover(); rec != nil {
				s.logger.Error("panic handling request", "path", r.URL.Path, "panic", rec)
				s.writeJSON(w, models.FailedHTTPResponse("Critical Internal Error While handling request"))
			}
		}()
		next.ServeHTTP(w, r)
	})
}

// maxRequestBodyBytes matches Kestrel's default MaxRequestBodySize on the C# worker.
const maxRequestBodyBytes = 30_000_000

// validSecret checks Action-Delay-Proxy-Secret in constant time; an empty secret never matches.
func (s *Server) validSecret(r *http.Request) bool {
	secret := r.Header.Get("Action-Delay-Proxy-Secret")
	return secret != "" && subtle.ConstantTimeCompare([]byte(secret), []byte(s.cfg.HttpRequestSecret)) == 1
}

// Run serves the proxy API on every configured Kestrel endpoint (like the C# worker), https ones
// with the endpoint's .pfx certificate. Every listener is opened before any is served, so a bad
// address or certificate fails Run up front instead of leaving that endpoint quietly missing.
func (s *Server) Run(ctx context.Context) error {
	mux := http.NewServeMux()
	handler := s.recoverJSON(mux)
	mux.HandleFunc("/http", s.handleHTTP)
	mux.HandleFunc("/DNS", s.handleDNS)
	mux.HandleFunc("/ICMP", s.handleICMP)
	mux.HandleFunc("/health", s.handleHealth)

	endpoints := s.cfg.Endpoints
	if len(endpoints) == 0 {
		endpoints = []config.Endpoint{{Name: "Default", URL: "http://:7843"}}
	}

	type listener struct {
		name string
		ln   net.Listener
		srv  *http.Server
	}
	var listeners []listener
	for _, ep := range endpoints {
		// WriteTimeout covers the probe itself, which may run up to the 120s TimeoutMs cap.
		srv := &http.Server{Handler: handler, ReadHeaderTimeout: 10 * time.Second, ReadTimeout: 60 * time.Second,
			WriteTimeout: 150 * time.Second, IdleTimeout: 120 * time.Second}
		addr, https, err := ep.ListenAddr()
		if err == nil && https {
			var cert tls.Certificate
			if cert, err = loadPFX(ep.CertPath, ep.CertPassword); err == nil {
				// ServeTLS adds h2 to ALPN: HTTP/1.1 and HTTP/2 like Kestrel's Http1AndHttp2.
				srv.TLSConfig = &tls.Config{Certificates: []tls.Certificate{cert}}
			}
		}
		var ln net.Listener
		if err == nil {
			ln, err = net.Listen("tcp", addr)
		}
		if err != nil {
			for _, l := range listeners {
				l.ln.Close()
			}
			return fmt.Errorf("endpoint %s (%s): %w", ep.Name, ep.URL, err)
		}
		listeners = append(listeners, listener{ep.Name, ln, srv})
	}

	var wg sync.WaitGroup
	errs := make(chan error, len(listeners))
	for _, l := range listeners {
		s.logger.Info("starting HTTP server", "endpoint", l.name, "addr", l.ln.Addr().String(), "https", l.srv.TLSConfig != nil)
		wg.Add(1)
		go func() {
			defer wg.Done()
			var err error
			if l.srv.TLSConfig != nil {
				err = l.srv.ServeTLS(l.ln, "", "")
			} else {
				err = l.srv.Serve(l.ln)
			}
			if err != nil && !errors.Is(err, http.ErrServerClosed) {
				errs <- fmt.Errorf("endpoint %s: %w", l.name, err)
			}
		}()
	}

	go func() {
		<-ctx.Done()
		for _, l := range listeners {
			l.srv.Shutdown(context.Background())
		}
	}()

	wg.Wait()
	close(errs)
	return errors.Join(collect(errs)...)
}

func collect(errs <-chan error) []error {
	var out []error
	for err := range errs {
		out = append(out, err)
	}
	return out
}

// loadPFX reads a PKCS#12 file (Kestrel's Certificate.Path), including the AES/PBES2 ones that
// current .NET and OpenSSL write.
func loadPFX(path, password string) (tls.Certificate, error) {
	if path == "" {
		return tls.Certificate{}, errors.New("https endpoint has no Certificate.Path")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return tls.Certificate{}, err
	}
	key, leaf, chain, err := pkcs12.DecodeChain(data, password)
	if err != nil {
		return tls.Certificate{}, fmt.Errorf("%s: %w", path, err)
	}
	cert := tls.Certificate{PrivateKey: key, Leaf: leaf, Certificate: [][]byte{leaf.Raw}}
	for _, c := range chain {
		cert.Certificate = append(cert.Certificate, c.Raw)
	}
	return cert, nil
}

func (s *Server) handleHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		s.writeJSON(w, models.FailedHTTPResponse("Method not allowed"))
		return
	}

	if !s.validSecret(r) {
		s.writeJSON(w, models.FailedHTTPResponse("Invalid Proxy Secret"))
		return
	}

	url := r.Header.Get("Action-Delay-Proxy-URL")
	if url == "" {
		s.writeJSON(w, models.FailedHTTPResponse("Invalid Proxy URL"))
		return
	}

	req := &models.HTTPRequest{
		URL:     url,
		Headers: make(map[string]string),
	}

	// Parse headers
	for k, v := range r.Header {
		if strings.HasPrefix(k, "Action-Delay-Proxy-Header-") {
			headerName := strings.TrimPrefix(k, "Action-Delay-Proxy-Header-")
			req.Headers[headerName] = v[0]
		}
	}

	// Parse other options
	if v := headerInt(r, "Action-Delay-Proxy-TimeoutMs"); v != nil {
		req.TimeoutMs = v
	}
	req.NetType = headerNetType(r, "Action-Delay-Proxy-NetType")
	if v := headerInt(r, "Action-Delay-Proxy-HttpType"); v != nil {
		req.HttpType = v
	}
	if v := headerInt(r, "Action-Delay-Proxy-RetriesCount"); v != nil {
		req.RetriesCount = v
	}
	if v := headerBool(r, "Action-Delay-Proxy-EnableConnectionReuse"); v != nil {
		req.EnableConnectionReuse = v
	}
	if v := headerInt(r, "Action-Delay-Proxy-Method"); v != nil {
		mt := models.MethodType(*v)
		req.Method = &mt
	}
	req.ContentType = r.Header.Get("Action-Delay-Proxy-ContentType")
	if v := headerBool(r, "Action-Delay-Proxy-ReturnBody"); v != nil {
		req.ReturnBody = v
	}
	if v := headerBool(r, "Action-Delay-Proxy-ReturnBodyOnError"); v != nil {
		req.ReturnBodyOnError = v
	}
	req.DNSResolveOverride = r.Header.Get("Action-Delay-Proxy-DNS-Override")
	req.CustomDNSServerOverride = r.Header.Get("Action-Delay-Proxy-CustomDNSServerOverride")
	if v := headerBool(r, "Action-Delay-Proxy-DisableAutomaticResponseDecompression"); v != nil {
		req.DisableAutoDecompression = v
	}

	// Read body, capped like Kestrel's default MaxRequestBodySize
	if r.Body != nil {
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxRequestBodyBytes))
		if err == nil && len(body) > 0 {
			req.Body = body
		}
	}

	resp := s.worker.HTTPService().PerformRequestWithTiming(r.Context(), req)
	s.writeJSON(w, resp)
}

func (s *Server) handleDNS(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		s.writeJSON(w, models.FailedDNSResponse("Unknown", "Unknown", "Method not allowed"))
		return
	}

	if !s.validSecret(r) {
		s.writeJSON(w, models.FailedDNSResponse("Unknown", "Unknown", "Invalid Proxy Secret"))
		return
	}

	queryName := r.Header.Get("Action-Delay-Proxy-QueryName")
	if queryName == "" {
		s.writeJSON(w, models.FailedDNSResponse("Unknown", "Unknown", "Invalid Proxy QueryName"))
		return
	}

	queryType := r.Header.Get("Action-Delay-Proxy-QueryType")
	if queryType == "" {
		s.writeJSON(w, models.FailedDNSResponse("Unknown", "Unknown", "Invalid Proxy QueryType"))
		return
	}

	dnsServer := r.Header.Get("Action-Delay-Proxy-DnsServer")
	if dnsServer == "" {
		s.writeJSON(w, models.FailedDNSResponse("Unknown", "Unknown", "Invalid Proxy DnsServer"))
		return
	}

	req := &models.DNSRequest{
		QueryName: queryName,
		QueryType: queryType,
		DnsServer: dnsServer,
	}

	if v := headerInt(r, "Action-Delay-Proxy-TimeoutMs"); v != nil {
		req.TimeoutMs = v
	}
	req.NetType = headerNetType(r, "Action-Delay-Proxy-NetType")
	if v := headerBool(r, "Action-Delay-Proxy-RequestNSID"); v != nil {
		req.RequestNSID = v
	}

	resp := s.worker.DNSService().PerformLookup(r.Context(), req)
	s.writeJSON(w, resp)
}

func (s *Server) handleICMP(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		s.writeJSON(w, models.FailedPingResponse("Method not allowed"))
		return
	}

	if !s.validSecret(r) {
		s.writeJSON(w, models.FailedPingResponse("Invalid Proxy Secret"))
		return
	}

	hostname := r.Header.Get("Action-Delay-Proxy-HostName")
	if hostname == "" {
		s.writeJSON(w, models.FailedPingResponse("Invalid Proxy Hostname"))
		return
	}

	req := &models.PingRequest{
		Hostname: hostname,
	}

	if v := headerInt(r, "Action-Delay-Proxy-PingCount"); v != nil {
		req.PingCount = v
	}
	req.CustomDNSServerOverride = r.Header.Get("Action-Delay-Proxy-CustomDNSServerOverride")
	if v := headerInt(r, "Action-Delay-Proxy-TimeoutMs"); v != nil {
		req.TimeoutMs = v
	}
	req.NetType = headerNetType(r, "Action-Delay-Proxy-NetType")

	resp := s.worker.PingService().PerformPing(r.Context(), req)
	s.writeJSON(w, resp)
}

func (s *Server) writeJSON(w http.ResponseWriter, data any) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(data)
}

func (s *Server) handleHealth(w http.ResponseWriter, r *http.Request) {
	status := map[string]any{
		"status":   "ok",
		"location": s.cfg.Location,
		"nats":     s.worker.NATSStatus(),
	}

	// Set status based on NATS connection
	if len(s.cfg.NATSConnectionURLs) > 0 && !s.worker.IsConnected() {
		status["status"] = "degraded"
		w.WriteHeader(http.StatusServiceUnavailable)
	}

	s.writeJSON(w, status)
}

func headerInt(r *http.Request, key string) *int {
	v := r.Header.Get(key)
	if v == "" {
		return nil
	}
	i, err := strconv.Atoi(v)
	if err != nil {
		return nil
	}
	return &i
}

func headerNetType(r *http.Request, key string) *models.NetType {
	if v := headerInt(r, key); v != nil {
		nt := models.NetType(*v)
		return &nt
	}
	return nil
}

func headerBool(r *http.Request, key string) *bool {
	v := r.Header.Get(key)
	if v == "" {
		return nil
	}
	b, err := strconv.ParseBool(v)
	if err != nil {
		return nil
	}
	return &b
}
