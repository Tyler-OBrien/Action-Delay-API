package bunnystats

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

// world is Bunny's lists, its servers, ipinfo and the worker, all local.
type world struct {
	t      *testing.T
	runner *Runner
	logs   *bytes.Buffer
	ipinfo map[string]string // JSON by IP
	lists  map[string]string // body by path

	mu           sync.Mutex
	updates      []string
	updateKey    string
	updateStatus int
	probeHosts   []string
	ipinfoTokens []string

	plainURL string
	start    func(ip string, handler http.HandlerFunc) // starts a Bunny server at that address
}

func bunny(server, colo, metal string) http.HandlerFunc {
	return func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Server", server)
		if colo != "" {
			w.Header().Set("colo", colo)
			w.Header().Set("metal", metal)
		}
		_, _ = io.WriteString(w, "ok")
	}
}

func newWorld(t *testing.T) *world {
	t.Helper()
	w := &world{t: t, logs: &bytes.Buffer{}, ipinfo: map[string]string{},
		lists: map[string]string{}, updateStatus: http.StatusOK}

	// One plain server plays the lists, ipinfo and the worker. Each Bunny server gets its own
	// TLS listener (w.start), and the dialer sends each server IP to its listener.
	plain := httptest.NewServer(http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		switch {
		case strings.HasPrefix(r.URL.Path, "/lists/"):
			body, found := w.lists[strings.TrimPrefix(r.URL.Path, "/lists/")]
			if !found {
				http.Error(rw, "gone", http.StatusServiceUnavailable)
				return
			}
			assert.Equal(t, "Update Edge Server List", r.Header.Get("User-Agent"))
			_, _ = io.WriteString(rw, body)
		case strings.HasPrefix(r.URL.Path, "/lite/"):
			w.mu.Lock()
			w.ipinfoTokens = append(w.ipinfoTokens, r.URL.Query().Get("token"))
			w.mu.Unlock()
			body, found := w.ipinfo[strings.TrimPrefix(r.URL.Path, "/lite/")]
			if !found {
				http.Error(rw, "rate limited", http.StatusTooManyRequests)
				return
			}
			_, _ = io.WriteString(rw, body)
		case r.URL.Path == "/update-provider-names":
			body, _ := io.ReadAll(r.Body)
			w.mu.Lock()
			w.updates = append(w.updates, string(body))
			w.updateKey = r.Header.Get("apiKey")
			w.mu.Unlock()
			rw.WriteHeader(w.updateStatus)
		}
	}))
	t.Cleanup(plain.Close)

	listeners := map[string]string{} // server IP -> local address
	w.runner = New(slog.New(slog.NewTextHandler(w.logs, &slog.HandlerOptions{Level: slog.LevelDebug})), "ipinfo-token", "update-key")
	w.runner.Lists = nil
	w.runner.ProbeURL = "https://whereami.bunny.chaika.me/cache"
	w.runner.IPInfoURL = plain.URL + "/lite/"
	w.runner.UpdateURL = plain.URL + "/update-provider-names"
	w.runner.Timeout = 2 * time.Second
	w.runner.DialAddress = func(ip netip.Addr, _ string) string {
		w.mu.Lock()
		defer w.mu.Unlock()
		if address, found := listeners[ip.String()]; found {
			return address
		}
		return "127.0.0.1:1" // a server that is down
	}
	w.start = func(ip string, handler http.HandlerFunc) {
		server := httptest.NewTLSServer(http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
			w.mu.Lock()
			w.probeHosts = append(w.probeHosts, r.Host+r.URL.Path)
			w.mu.Unlock()
			handler(rw, r)
		}))
		t.Cleanup(server.Close)
		w.mu.Lock()
		listeners[ip] = strings.TrimPrefix(server.URL, "https://")
		w.mu.Unlock()
	}
	w.plainURL = plain.URL
	return w
}

func (w *world) list(name string, ips ...string) {
	body, _ := json.Marshal(ips)
	w.lists[name] = string(body)
	w.runner.Lists = append(w.runner.Lists, w.plainURL+"/lists/"+name)
}

func TestRunSendsTheRegionMap(t *testing.T) {
	w := newWorld(t)
	w.start("89.187.188.227", bunny("BunnyCDN-DE1-1047", "DE", "1047"))
	w.start("89.187.188.228", bunny("BunnyCDN-DE1-1048", "DE", "1048"))
	w.start("185.93.1.243", bunny("BunnyCDN-DE1-900", "DE", "900"))
	w.start("156.146.40.49", bunny("BunnyCDN-NY1-12", "", "")) // older server: no colo and metal headers
	w.start("2400:52e0:1500::714:1", bunny("BunnyCDN-SG1-5", "SG", "5"))
	w.start("138.199.24.209", func(rw http.ResponseWriter, _ *http.Request) { // something else answers on this address
		rw.Header().Set("Server", "nginx")
		rw.WriteHeader(http.StatusForbidden)
	})
	w.ipinfo["89.187.188.227"] = `{"ip":"89.187.188.227","asn":"AS60068","as_name":"Datacamp Limited","country":"Germany","continent":"Europe"}`
	w.ipinfo["89.187.188.228"] = `{"asn":"AS60068","as_name":"Datacamp Limited","country":"Germany","continent":"Europe"}`
	w.ipinfo["185.93.1.243"] = `{"asn":"AS24940","as_name":"Hetzner Online GmbH","country":"Germany","continent":"Europe"}`
	w.ipinfo["156.146.40.49"] = `{"asn":"AS212238","as_name":"","country":"United States","continent":"North America"}`
	w.ipinfo["2400:52e0:1500::714:1"] = `{"asn":"AS60068","as_name":"Datacamp Limited","country":"Singapore","continent":"Asia"}`
	// The same address is in two lists, as in Bunny's real ones (603 and 436 entries, 89.187.188.227 first in both).
	w.list("edgeserverlist", "89.187.188.227", "89.187.188.228", "185.93.1.243", "156.146.40.49", "138.199.24.209", "195.181.166.158", "not-an-ip")
	w.list("edgeserverlist-v6", "2400:52e0:1500::714:1")
	w.list("cdnserverlist", "89.187.188.227", "185.93.1.243")
	w.runner.Lists = append(w.runner.Lists, w.plainURL+"/lists/missing") // one list is down

	require.NoError(t, w.runner.Run(context.Background()))

	require.Len(t, w.updates, 1)
	assert.JSONEq(t, `[
		{"provider": "Datacamp Limited (AS60068), Hetzner Online GmbH (AS24940)", "region": "DE"},
		{"provider": "AS212238", "region": "NY1"}
	]`, w.updates[0], "IPv4 only, most servers first, the region from the Server header when colo is missing")
	assert.True(t, strings.HasPrefix(w.updates[0], `[{"provider":"Datacamp`), "provider before region, sorted by region")
	assert.Equal(t, "update-key", w.updateKey)

	logs := w.logs.String()
	assert.Contains(t, logs, "Resolved 7 IPs, 10 total fetched and then deduplicated")
	assert.Contains(t, logs, "Could not read a server list")
	assert.Contains(t, logs, `msg="Failed for IP" ip=195.181.166.158`)
	assert.Contains(t, logs, "Provider: Datacamp Limited (AS60068) - Servers: 2 - Continents: Europe (2) - Regions: DE (2)")
	assert.Contains(t, logs, "Provider: Datacamp Limited (AS60068) - Servers: 1 - Continents: Asia (1) - Regions: SG (1)")
	assert.Contains(t, logs, `level=WARN msg=Flagged ip=138.199.24.209 family=IPv4 status=403 bunny_server_header=false colo_metal_headers=false server=nginx`)
	assert.Contains(t, logs, `level=WARN msg=Flagged ip=156.146.40.49 family=IPv4 status=200 bunny_server_header=true colo_metal_headers=false`)
	assert.Contains(t, logs, `msg="Totals (responding servers)" responded=6 working=5 non_success_status=1 missing_bunny_server_header=1 missing_colo_metal=2 flagged=2`)
	assert.NotContains(t, logs, "ipinfo-token")
	assert.NotContains(t, logs, "update-key")

	for _, host := range w.probeHosts {
		assert.Equal(t, "whereami.bunny.chaika.me/cache", host, "every server is asked for the same name")
	}
	for _, token := range w.ipinfoTokens {
		assert.Equal(t, "ipinfo-token", token)
	}
}

func TestNothingIsSentWhenNoServerAnswers(t *testing.T) {
	// A run with no route to the servers. The .NET tool posted an empty list.
	w := newWorld(t)
	w.list("edgeserverlist", "89.187.188.227", "89.187.188.228")
	err := w.runner.Run(context.Background())
	assert.ErrorIs(t, err, ErrNothingToSend)
	assert.Empty(t, w.updates)

	// And when the lists themselves cannot be read.
	w = newWorld(t)
	w.runner.Lists = []string{w.plainURL + "/lists/missing"}
	assert.ErrorIs(t, w.runner.Run(context.Background()), ErrNothingToSend)
	assert.Empty(t, w.updates)
}

func TestProviderLookupFailureStillCountsTheServer(t *testing.T) {
	w := newWorld(t)
	w.start("89.187.188.227", bunny("BunnyCDN-DE1-1047", "DE", "1047"))
	w.list("edgeserverlist", "89.187.188.227") // ipinfo has nothing for it: HTTP 429
	require.NoError(t, w.runner.Run(context.Background()))
	assert.JSONEq(t, `[{"provider":"Unknown","region":"DE"}]`, w.updates[0])
	assert.Contains(t, w.logs.String(), `msg="Error resolving provider" ip=89.187.188.227 error="HTTP 429"`)
	assert.NotContains(t, w.logs.String(), "ipinfo-token")
}

func TestDryRunSendsNothing(t *testing.T) {
	w := newWorld(t)
	w.start("89.187.188.227", bunny("BunnyCDN-DE1-1047", "DE", "1047"))
	w.ipinfo["89.187.188.227"] = `{"asn":"AS60068","as_name":"Datacamp Limited"}`
	w.list("edgeserverlist", "89.187.188.227")
	w.runner.DryRun = true
	require.NoError(t, w.runner.Run(context.Background()))
	assert.Empty(t, w.updates)
	assert.Contains(t, w.logs.String(), `msg="Dry run, would send" region=DE provider="Datacamp Limited (AS60068)"`)
}

func TestRefusedUpdateIsAnError(t *testing.T) {
	w := newWorld(t)
	w.start("89.187.188.227", bunny("BunnyCDN-DE1-1047", "DE", "1047"))
	w.list("edgeserverlist", "89.187.188.227")
	w.updateStatus = http.StatusUnauthorized
	err := w.runner.Run(context.Background())
	require.Error(t, err)
	assert.Contains(t, err.Error(), "401")
	assert.NotContains(t, err.Error(), "update-key")
}

func TestMappings(t *testing.T) {
	ok := func(ip, region, provider string, v6 bool) Result {
		return Result{IP: ip, IPv6: v6, Region: region, Provider: provider, Status: 200, BunnyServer: true, ColoMetal: true}
	}
	mappings := Mappings([]Result{
		ok("1", "NY", "B (AS2)", false), ok("2", "NY", "A (AS1)", false), ok("3", "NY", "B (AS2)", false),
		ok("4", "LA", "Z (AS9)", false), ok("5", "LA", "A (AS1)", false), // a tie: by name
		ok("6", "SG", "A (AS1)", true), // IPv6 is not sent
		ok("7", "", "A (AS1)", false),  // no region: nothing to update
		{IP: "8", Region: "FR", Provider: "A (AS1)", Status: 503, BunnyServer: true},  // not working
		{IP: "9", Region: "UK", Provider: "A (AS1)", Status: 200, BunnyServer: false}, // not a Bunny server
	})
	assert.Equal(t, []Mapping{{"A (AS1), Z (AS9)", "LA"}, {"B (AS2), A (AS1)", "NY"}}, mappings)
	assert.Empty(t, Mappings(nil))
}
