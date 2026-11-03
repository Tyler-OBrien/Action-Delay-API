package metrics

import (
	"sort"
	"sync"
	"time"
)

const (
	maxLabeledHosts = 100
	maxTrackedHosts = 10000 // counts kept for ranking; beyond this new hosts are not tracked until the next rerank
	otherHost       = "_other"
)

// hostLabeler gives the busiest hosts their own label value and folds the rest into "_other".
// Hosts are labeled as they appear until maxLabeledHosts are taken; every rerank the labeled set
// becomes the top maxLabeledHosts by requests in the last window, and series of hosts that drop
// out are deleted.
type hostLabeler struct {
	mu      sync.Mutex
	counts  map[string]uint64 // requests per host in the current window
	labeled map[string]bool
	onEvict func(host string)
}

var hosts = &hostLabeler{counts: map[string]uint64{}, labeled: map[string]bool{}}

func (l *hostLabeler) label(host string) string {
	host = NormalizeHost(host)
	if host == "" {
		return otherHost
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if _, ok := l.counts[host]; ok || len(l.counts) < maxTrackedHosts {
		l.counts[host]++
	}
	if l.labeled[host] {
		return host
	}
	if len(l.labeled) < maxLabeledHosts {
		l.labeled[host] = true
		return host
	}
	return otherHost
}

func (l *hostLabeler) rerankEvery(d time.Duration) {
	for range time.Tick(d) {
		l.rerank()
	}
}

func (l *hostLabeler) rerank() {
	l.mu.Lock()
	type hc struct {
		host  string
		count uint64
	}
	ranked := make([]hc, 0, len(l.counts))
	for h, c := range l.counts {
		ranked = append(ranked, hc{h, c})
	}
	sort.Slice(ranked, func(i, j int) bool { return ranked[i].count > ranked[j].count })
	top := map[string]bool{}
	for i := 0; i < len(ranked) && i < maxLabeledHosts; i++ {
		top[ranked[i].host] = true
	}
	var evicted []string
	for h := range l.labeled {
		if !top[h] {
			evicted = append(evicted, h)
		}
	}
	l.labeled = top
	l.counts = map[string]uint64{}
	onEvict := l.onEvict
	l.mu.Unlock()

	if onEvict != nil {
		for _, h := range evicted {
			onEvict(h)
		}
	}
}
