// Package bunnystats finds out which network provider hosts each Bunny CDN region. It takes
// Bunny's public lists of server addresses, asks every server who it is, looks up each address's
// network at ipinfo.io, and sends the region-to-provider map to the worker that keeps the Bunny
// region table (bunny-vector-log-ingest), which stores it as each region's provider.
package bunnystats

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"sort"
	"strings"
	"sync"
	"time"
)

// The places the .NET tool talked to.
var DefaultLists = []string{
	"https://bunnycdn.com/api/system/edgeserverlist",
	"https://bunnycdn.com/api/system/edgeserverlist/IPv6",
	"https://bunnycdn.com/api/system/cdnserverlist",
	"https://bunnycdn.com/api/system/cdnserverlist/IPv6",
}

const (
	DefaultProbeURL  = "https://whereami.bunny.chaika.me/cache"
	DefaultIPInfoURL = "https://api.ipinfo.io/lite/"
	DefaultUpdateURL = "https://bunny-vector-log-ingest.workers.chaika.me/update-provider-names"

	unknown = "Unknown"
)

// Result is what one server answered and where its address belongs.
type Result struct {
	IP        string
	IPv6      bool
	Region    string
	ServerID  string
	Provider  string
	Country   string
	Continent string
	Status    int
	// BunnyServer: the Server header names Bunny. ColoMetal: it sent both the colo and the metal header.
	BunnyServer bool
	ColoMetal   bool
}

// Working reports whether the server answered as a Bunny server should.
func (r Result) Working() bool {
	return r.Status >= 200 && r.Status <= 299 && r.BunnyServer
}

// Flagged reports whether anything about the answer was off.
func (r Result) Flagged() bool {
	return r.Status < 200 || r.Status > 299 || !r.BunnyServer || !r.ColoMetal
}

// Mapping is one region and the providers hosting it, the most common first.
type Mapping struct {
	Provider string `json:"provider"`
	Region   string `json:"region"`
}

// Runner does one run.
type Runner struct {
	Logger      *slog.Logger
	Lists       []string
	ProbeURL    string
	IPInfoURL   string
	IPInfoToken string
	UpdateURL   string
	UpdateKey   string
	Parallel    int
	Timeout     time.Duration
	Client      *http.Client // for the lists, ipinfo and the update
	DryRun      bool         // do everything but send the update

	// DialAddress returns where to connect for a server address. Tests point it at a local server.
	DialAddress func(ip netip.Addr, port string) string
}

// New returns a Runner with the .NET tool's settings: 20 servers at a time, 10 seconds each.
func New(logger *slog.Logger, ipInfoToken, updateKey string) *Runner {
	return &Runner{
		Logger: logger, Lists: DefaultLists, ProbeURL: DefaultProbeURL, IPInfoURL: DefaultIPInfoURL,
		IPInfoToken: ipInfoToken, UpdateURL: DefaultUpdateURL, UpdateKey: updateKey,
		Parallel: 20, Timeout: 10 * time.Second, Client: &http.Client{Timeout: 30 * time.Second},
		DialAddress: func(ip netip.Addr, port string) string { return net.JoinHostPort(ip.String(), port) },
	}
}

// ErrNothingToSend means no IPv4 server answered as a Bunny server, so there is no map to send.
var ErrNothingToSend = errors.New("no working IPv4 server with a region, nothing sent")

// Run does the whole job.
func (r *Runner) Run(ctx context.Context) error {
	ips, fetched := r.ServerIPs(ctx)
	r.Logger.Info(fmt.Sprintf("Resolved %d IPs, %d total fetched and then deduplicated", len(ips), fetched))

	results := r.ProbeAll(ctx, ips)
	if err := ctx.Err(); err != nil {
		return err
	}
	r.logProviders("Bunny Servers By Provider (IPv4):", results, false)
	r.logProviders("Bunny Servers By Provider (IPv6):", results, true)
	working, nonSuccess, noBunny, noColoMetal, flagged := 0, 0, 0, 0, 0
	for _, result := range results {
		if result.Working() {
			working++
		}
		if result.Status < 200 || result.Status > 299 {
			nonSuccess++
		}
		if !result.BunnyServer {
			noBunny++
		}
		if !result.ColoMetal {
			noColoMetal++
		}
		if result.Flagged() {
			flagged++
		}
	}
	r.Logger.Info("Totals (responding servers)", "responded", len(results), "working", working,
		"non_success_status", nonSuccess, "missing_bunny_server_header", noBunny,
		"missing_colo_metal", noColoMetal, "flagged", flagged)

	mappings := Mappings(results)
	if len(mappings) == 0 {
		// Sending an empty list would say nothing, and this is how a run with no network ends.
		return ErrNothingToSend
	}
	if r.DryRun {
		for _, mapping := range mappings {
			r.Logger.Info("Dry run, would send", "region", mapping.Region, "provider", mapping.Provider)
		}
		r.Logger.Info("Dry run, nothing sent", "regions", len(mappings))
		return nil
	}
	return r.send(ctx, mappings)
}

// ServerIPs downloads Bunny's lists and returns the distinct addresses, and how many were listed
// in all. A list that fails is logged and skipped.
func (r *Runner) ServerIPs(ctx context.Context) ([]netip.Addr, int) {
	seen := map[netip.Addr]bool{}
	var ips []netip.Addr
	fetched := 0
	for _, list := range r.Lists {
		var entries []string
		if err := r.getJSON(ctx, list, map[string]string{"User-Agent": "Update Edge Server List", "Accept": "application/json"}, &entries); err != nil {
			r.Logger.Warn("Could not read a server list", "list", list, "error", err.Error())
			continue
		}
		fetched += len(entries)
		for _, entry := range entries {
			ip, err := netip.ParseAddr(strings.TrimSpace(entry))
			if err != nil || seen[ip] {
				continue
			}
			seen[ip] = true
			ips = append(ips, ip)
		}
	}
	return ips, fetched
}

// ProbeAll asks every server, Parallel at a time. Servers that do not answer are left out.
func (r *Runner) ProbeAll(ctx context.Context, ips []netip.Addr) []Result {
	var (
		mu      sync.Mutex
		results []Result
		group   sync.WaitGroup
	)
	slots := make(chan struct{}, r.Parallel)
	for _, ip := range ips {
		select {
		case <-ctx.Done():
		case slots <- struct{}{}:
			group.Go(func() {
				defer func() { <-slots }()
				result, err := r.Probe(ctx, ip)
				if err != nil {
					if ctx.Err() == nil {
						r.Logger.Info("Failed for IP", "ip", ip.String(), "error", err.Error())
					}
					return
				}
				mu.Lock()
				results = append(results, result)
				mu.Unlock()
			})
		}
	}
	group.Wait()
	sort.Slice(results, func(i, j int) bool { return results[i].IP < results[j].IP })
	return results
}

// Probe asks one server who it is: a request for ProbeURL sent to that address, whatever the
// name resolves to and whatever certificate the server shows.
func (r *Runner) Probe(ctx context.Context, ip netip.Addr) (Result, error) {
	target, err := url.Parse(r.ProbeURL)
	if err != nil {
		return Result{}, err
	}
	dialer := &net.Dialer{Timeout: r.Timeout}
	transport := &http.Transport{
		DialContext: func(ctx context.Context, network, address string) (net.Conn, error) {
			_, port, _ := net.SplitHostPort(address)
			return dialer.DialContext(ctx, "tcp", r.DialAddress(ip, port))
		},
		TLSClientConfig:   &tls.Config{InsecureSkipVerify: true, ServerName: target.Hostname()}, //nolint:gosec // the servers are addressed by IP; only their headers are read
		DisableKeepAlives: true,
		ForceAttemptHTTP2: true,
	}
	defer transport.CloseIdleConnections()
	ctx, cancel := context.WithTimeout(ctx, r.Timeout)
	defer cancel()
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, r.ProbeURL, nil)
	if err != nil {
		return Result{}, err
	}
	response, err := (&http.Client{Transport: transport}).Do(request)
	if err != nil {
		var urlErr *url.Error
		if errors.As(err, &urlErr) {
			err = urlErr.Err
		}
		return Result{}, err
	}
	defer response.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 1<<20))

	result := Result{IP: ip.String(), IPv6: ip.Is6() && !ip.Is4In6(), Status: response.StatusCode,
		Provider: unknown, Country: unknown, Continent: unknown}
	server := response.Header.Get("Server")
	result.BunnyServer = strings.Contains(strings.ToLower(strings.Join(response.Header.Values("Server"), ", ")), "bunny")
	colo, metal := response.Header.Get("colo"), response.Header.Get("metal")
	if result.ColoMetal = colo != "" && metal != ""; result.ColoMetal {
		result.Region, result.ServerID = colo, metal
	}
	// Server: BunnyCDN-DE1-1047 also carries the region and the server.
	if parts := strings.Split(server, "-"); server != "" {
		if strings.TrimSpace(result.Region) == "" && len(parts) > 1 && strings.TrimSpace(parts[1]) != "" {
			result.Region = parts[1]
		}
		if strings.TrimSpace(result.ServerID) == "" && len(parts) > 2 && strings.TrimSpace(parts[2]) != "" {
			result.ServerID = parts[2]
		}
	}
	if info, err := r.lookup(ctx, ip); err != nil {
		r.Logger.Info("Error resolving provider", "ip", ip.String(), "error", err.Error())
	} else {
		switch {
		case strings.TrimSpace(info.Name) != "":
			result.Provider = info.Name + " (" + info.ASN + ")"
		case strings.TrimSpace(info.ASN) != "":
			result.Provider = info.ASN
		}
		result.Country, result.Continent = info.Country, info.Continent
	}
	if result.Flagged() {
		family := "IPv4"
		if result.IPv6 {
			family = "IPv6"
		}
		r.Logger.Warn("Flagged", "ip", result.IP, "family", family, "status", result.Status,
			"bunny_server_header", result.BunnyServer, "colo_metal_headers", result.ColoMetal, "server", server)
	}
	r.Logger.Debug("Response", "ip", result.IP, "proto", response.Proto, "status", result.Status, "server", server,
		"region", result.Region, "server_id", result.ServerID, "provider", result.Provider)
	return result, nil
}

type ipInfo struct {
	Name      string `json:"as_name"`
	ASN       string `json:"asn"`
	Country   string `json:"country"`
	Continent string `json:"continent"`
}

func (r *Runner) lookup(ctx context.Context, ip netip.Addr) (ipInfo, error) {
	var info ipInfo
	err := r.getJSON(ctx, r.IPInfoURL+ip.String()+"?token="+url.QueryEscape(r.IPInfoToken), nil, &info)
	return info, err
}

// getJSON never puts the URL in an error: the ipinfo one carries the token.
func (r *Runner) getJSON(ctx context.Context, target string, headers map[string]string, into any) error {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
	if err != nil {
		return errors.New("the URL is not valid")
	}
	for name, value := range headers {
		request.Header.Set(name, value)
	}
	response, err := r.Client.Do(request)
	if err != nil {
		var urlErr *url.Error
		if errors.As(err, &urlErr) {
			err = urlErr.Err
		}
		return err
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode > 299 {
		return fmt.Errorf("HTTP %d", response.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(response.Body, 8<<20)).Decode(into)
}

type count struct {
	name string
	n    int
}

// ranked counts the values and returns them most common first, ties by name.
func ranked(values []string) []count {
	counts := map[string]int{}
	for _, value := range values {
		counts[value]++
	}
	out := make([]count, 0, len(counts))
	for name, n := range counts {
		out = append(out, count{name, n})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].n != out[j].n {
			return out[i].n > out[j].n
		}
		return out[i].name < out[j].name
	})
	return out
}

// Mappings is what gets sent: for each region with a working IPv4 server, its providers, the one
// with the most servers first. Sorted by region.
func Mappings(results []Result) []Mapping {
	byRegion := map[string][]string{}
	for _, result := range results {
		if result.Working() && !result.IPv6 && strings.TrimSpace(result.Region) != "" {
			byRegion[result.Region] = append(byRegion[result.Region], result.Provider)
		}
	}
	mappings := make([]Mapping, 0, len(byRegion))
	for region, providers := range byRegion {
		var names []string
		for _, provider := range ranked(providers) {
			names = append(names, provider.name)
		}
		mappings = append(mappings, Mapping{Provider: strings.Join(names, ", "), Region: region})
	}
	sort.Slice(mappings, func(i, j int) bool { return mappings[i].Region < mappings[j].Region })
	return mappings
}

func (r *Runner) logProviders(title string, results []Result, ipv6 bool) {
	r.Logger.Info(title)
	var providers []string
	for _, result := range results {
		if result.Working() && result.IPv6 == ipv6 {
			providers = append(providers, result.Provider)
		}
	}
	describe := func(counts []count) string {
		parts := make([]string, len(counts))
		for i, c := range counts {
			parts[i] = fmt.Sprintf("%s (%d)", c.name, c.n)
		}
		return strings.Join(parts, " | ")
	}
	for _, provider := range ranked(providers) {
		var continents, regions []string
		for _, result := range results {
			if result.Working() && result.IPv6 == ipv6 && result.Provider == provider.name {
				continents = append(continents, result.Continent)
				regions = append(regions, result.Region)
			}
		}
		r.Logger.Info(fmt.Sprintf("Provider: %s - Servers: %d - Continents: %s - Regions: %s",
			provider.name, provider.n, describe(ranked(continents)), describe(ranked(regions))))
	}
}

func (r *Runner) send(ctx context.Context, mappings []Mapping) error {
	body, err := json.Marshal(mappings)
	if err != nil {
		return err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, r.UpdateURL, bytes.NewReader(body))
	if err != nil {
		return err
	}
	request.Header.Set("apiKey", r.UpdateKey)
	request.Header.Set("Content-Type", "application/json")
	response, err := r.Client.Do(request)
	if err != nil {
		return fmt.Errorf("sending results to API: %w", err)
	}
	defer response.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 1<<20))
	if response.StatusCode < 200 || response.StatusCode > 299 {
		return fmt.Errorf("error sending results to API, got back %s %s", response.Proto, response.Status)
	}
	r.Logger.Info("Sent results to API, ran without error", "regions", len(mappings), "status", response.Status)
	return nil
}
