package lookingglass

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"math"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"
)

// Location is one place checks can run from.
type Location struct {
	Code      string  `json:"code"`
	Name      string  `json:"name"`
	Region    string  `json:"region"`
	Provider  string  `json:"provider"`
	ASN       int     `json:"asn"`
	Latitude  float64 `json:"latitude"`
	Longitude float64 `json:"longitude"`
	IPv6      bool    `json:"ipv6"`
	Available bool    `json:"available"`
}

// Regions are the region codes locations are grouped by, in the order they are shown.
var Regions = []struct{ Code, Name string }{
	{"NA", "North America"}, {"SA", "South America"}, {"EU", "Europe"}, {"ME", "Middle East"},
	{"AF", "Africa"}, {"AS", "Asia"}, {"OC", "Oceania"},
}

// Fleet knows the locations and which of them can take checks right now.
type Fleet struct {
	asker        Asker
	logger       *slog.Logger
	http         *http.Client
	locationsURL string   // the REST API's /v2/locations: names, regions, coordinates
	rosterURL    string   // the health check service's roster: disabled, IPv6
	only         []string // when not empty, the only codes to use

	mu        sync.RWMutex
	locations []Location
	problem   string
}

const refreshEvery = time.Minute

// Run refreshes the fleet until ctx ends.
func (f *Fleet) Run(ctx context.Context) {
	ticker := time.NewTicker(refreshEvery)
	defer ticker.Stop()
	for {
		f.Refresh(ctx)
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

// Refresh reads both lists and asks every worker whether it applies the rules for public probes.
// A list that cannot be read keeps its last known values.
func (f *Fleet) Refresh(ctx context.Context) {
	previous := map[string]Location{}
	next := f.Locations()
	for _, l := range next {
		previous[l.Code] = l
	}
	var problems []string
	if listed, err := f.readLocations(ctx); err != nil {
		problems = append(problems, "locations: "+err.Error())
	} else {
		next = listed
	}
	roster, err := f.readRoster(ctx)
	if err != nil {
		problems = append(problems, "roster: "+err.Error())
	}

	var checks sync.WaitGroup
	for i := range next {
		l := &next[i]
		disabled := false
		if err != nil {
			l.IPv6 = previous[l.Code].IPv6
		} else if r, ok := roster[l.Code]; ok {
			l.IPv6, disabled = r.ipv6, r.disabled
		} else {
			disabled = true
		}
		checks.Go(func() { l.Available = !disabled && f.appliesRules(ctx, l.Code) })
	}
	checks.Wait()

	available := 0
	for _, l := range next {
		if l.Available {
			available++
		}
	}
	problem := strings.Join(problems, "; ")
	f.mu.Lock()
	changed := problem != f.problem || available != count(f.locations)
	f.locations, f.problem = next, problem
	f.mu.Unlock()
	switch {
	case !changed || ctx.Err() != nil:
	case problem != "":
		f.logger.Warn("Fleet is being read from what was last known", "problem", problem, "available", available)
	default:
		f.logger.Info("Fleet", "locations", len(next), "available", available)
	}
}

func count(locations []Location) (available int) {
	for _, l := range locations {
		if l.Available {
			available++
		}
	}
	return available
}

// appliesRules asks a worker to ping nothing. One that has the rules refuses and repeats Public;
// an older one ignores the flag, and must not be given a stranger's target.
func (f *Fleet) appliesRules(ctx context.Context, code string) bool {
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	var reply pingReply
	err := f.asker.Ask(ctx, "PING-"+code, pingRequest{Public: true}, &reply)
	return err == nil && reply.Public && reply.FailureKind == "refused"
}

// distrust takes a location out until the next refresh, after a reply without Public.
func (f *Fleet) distrust(code string) {
	f.mu.Lock()
	defer f.mu.Unlock()
	next := slices.Clone(f.locations)
	for i := range next {
		if next[i].Code == code {
			next[i].Available = false
		}
	}
	f.locations = next
	f.logger.Error("A worker answered a public probe without its rules; not using it", "location", code)
}

// Locations is a copy of the current list.
func (f *Fleet) Locations() []Location {
	f.mu.RLock()
	defer f.mu.RUnlock()
	return slices.Clone(f.locations)
}

func (f *Fleet) readLocations(ctx context.Context) ([]Location, error) {
	var body struct {
		Data []struct {
			LocationName, FriendlyLocationName, FriendlyRegionName, Provider string
			ASN                                                              int
			LocationLatitude, LocationLongitude                              float64
			Enabled                                                          bool
		}
	}
	if err := f.getJSON(ctx, f.locationsURL, &body); err != nil {
		return nil, err
	}
	var out []Location
	for _, l := range body.Data {
		if !l.Enabled || len(f.only) > 0 && !slices.Contains(f.only, l.LocationName) {
			continue
		}
		out = append(out, Location{Code: l.LocationName, Name: l.FriendlyLocationName, Region: l.FriendlyRegionName,
			Provider: l.Provider, ASN: l.ASN, Latitude: l.LocationLatitude, Longitude: l.LocationLongitude})
	}
	if len(out) == 0 {
		return nil, fmt.Errorf("%s lists no location to use", f.locationsURL)
	}
	slices.SortFunc(out, func(a, b Location) int { return strings.Compare(a.Code, b.Code) })
	return out, nil
}

type rosterEntry struct{ disabled, ipv6 bool }

func (f *Fleet) readRoster(ctx context.Context) (map[string]rosterEntry, error) {
	var body struct {
		Locations []struct {
			Name        string
			Disabled    bool
			Diagnostics struct{ IPv6 struct{ Up bool } }
		}
	}
	if err := f.getJSON(ctx, f.rosterURL, &body); err != nil {
		return nil, err
	}
	if len(body.Locations) == 0 {
		return nil, fmt.Errorf("%s lists no locations", f.rosterURL)
	}
	out := map[string]rosterEntry{}
	for _, l := range body.Locations {
		out[l.Name] = rosterEntry{disabled: l.Disabled, ipv6: l.Diagnostics.IPv6.Up}
	}
	return out, nil
}

func (f *Fleet) getJSON(ctx context.Context, url string, v any) error {
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return err
	}
	resp, err := f.http.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("%s answered %s", url, resp.Status)
	}
	return json.NewDecoder(io.LimitReader(resp.Body, 8<<20)).Decode(v)
}

// pick turns what a caller asked for into locations. Groups leave out what cannot take the check;
// a location asked for by its code and unable to is an error. usable is the daily byte limit.
func (f *Fleet) pick(want []string, ipVersion int, usable func(code string) bool) ([]Location, []string, error) {
	var able []Location
	all := f.Locations()
	problem := map[string]string{} // code -> why not
	for _, l := range all {
		switch {
		case !l.Available:
			problem[l.Code] = "is not available right now"
		case ipVersion == 6 && !l.IPv6:
			problem[l.Code] = "has no IPv6"
		case !usable(l.Code):
			problem[l.Code] = "has used its traffic for today"
		default:
			problem[l.Code] = ""
			able = append(able, l)
		}
	}
	if len(want) == 0 {
		want = []string{"all"}
	}
	if len(want) > len(all)+len(Regions) {
		return nil, nil, invalid("Too many locations")
	}
	chosen := map[string]bool{}
	var asked []string
	for _, w := range want {
		w = strings.ToUpper(strings.TrimSpace(w))
		why, known := problem[w]
		switch {
		case w == "ALL":
			w = "all"
			for _, l := range able {
				chosen[l.Code] = true
			}
		case w == "SPREAD":
			w = "spread"
			for _, l := range spread(able, spreadSize) {
				chosen[l.Code] = true
			}
		case isRegion(w):
			for _, l := range able {
				if l.Region == w {
					chosen[l.Code] = true
				}
			}
		case !known:
			return nil, nil, invalid("%q is not a location; see /v1/locations", w)
		case why != "":
			return nil, nil, &Error{Status: http.StatusConflict, Code: "location_unavailable", Message: w + " " + why}
		default:
			chosen[w] = true
		}
		if !slices.Contains(asked, w) {
			asked = append(asked, w)
		}
	}
	slices.Sort(asked)
	var out []Location
	for _, l := range able {
		if chosen[l.Code] {
			out = append(out, l)
		}
	}
	if len(out) == 0 {
		return nil, nil, &Error{Status: http.StatusServiceUnavailable, Code: "location_unavailable", RetryAfter: refreshEvery,
			Message: "None of those locations can run this check right now"}
	}
	return out, asked, nil
}

func isRegion(code string) bool {
	return slices.ContainsFunc(Regions, func(r struct{ Code, Name string }) bool { return r.Code == code })
}

// spread picks n locations far from each other: each one is the farthest from those before it.
// The same fleet always gives the same ones, so that repeated checks can be compared and reused.
func spread(from []Location, n int) []Location {
	if len(from) <= n {
		return from
	}
	picked := []Location{from[0]}
	for len(picked) < n {
		var best Location
		farthest := -1.0
		for _, l := range from {
			nearest := math.Inf(1)
			for _, p := range picked {
				nearest = min(nearest, distance(l, p))
			}
			if nearest > farthest {
				best, farthest = l, nearest
			}
		}
		picked = append(picked, best)
	}
	return picked
}

// distance is the angle between two locations as seen from the centre of the earth.
func distance(a, b Location) float64 {
	const rad = math.Pi / 180
	sinLat, sinLon := math.Sin((b.Latitude-a.Latitude)*rad/2), math.Sin((b.Longitude-a.Longitude)*rad/2)
	h := sinLat*sinLat + math.Cos(a.Latitude*rad)*math.Cos(b.Latitude*rad)*sinLon*sinLon
	return 2 * math.Asin(math.Min(1, math.Sqrt(h)))
}
