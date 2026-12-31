package live

import (
	"net/http"
	"net/netip"
	"sync"
)

const (
	maxVisitors   = 1000 // on this server; nginx in front needs two of its connections for each
	maxPerAddress = 50   // an office or a mobile network can share one address
)

// places limits how many visitors are connected at once, all together and from one address.
type places struct {
	mu        sync.Mutex
	taken     int
	byAddress map[string]int
}

func newPlaces() *places { return &places{byAddress: map[string]int{}} }

// take gives the visitor a place until they call leave, and says whether there was one.
func (p *places) take(r *http.Request) (leave func(), ok bool) {
	address := visitorAddress(r)
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.taken >= maxVisitors || (address != "" && p.byAddress[address] >= maxPerAddress) {
		return nil, false
	}
	p.taken++
	p.byAddress[address]++
	return func() {
		p.mu.Lock()
		defer p.mu.Unlock()
		p.taken--
		if p.byAddress[address]--; p.byAddress[address] == 0 {
			delete(p.byAddress, address)
		}
	}, true
}

// visitorAddress is who Cloudflare says is connecting. An IPv6 line can have a /56 to pick
// addresses from, so that counts as one. It is empty for those who come through another CDN: they
// share its addresses, so only the limit for everyone together holds for them.
func visitorAddress(r *http.Request) string {
	address, err := netip.ParseAddr(r.Header.Get("CF-Connecting-IP"))
	if err != nil {
		return ""
	}
	if address = address.Unmap(); address.Is6() {
		network, _ := address.WithZone("").Prefix(56)
		return network.String()
	}
	return address.String()
}
