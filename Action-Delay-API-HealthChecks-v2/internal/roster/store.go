package roster

import "sync/atomic"

// published is the set of views derived from one cycle. Holding them behind a single pointer
// means the endpoints can never serve different generations of the roster.
type published struct {
	full *Response
	// lean withholds the per-location transport URL; leanURL carries it. Both are derived
	// from the same Response, so which one a caller gets never changes what it reports.
	lean    *LeanResponse
	leanURL *LeanResponse
}

// Store holds the roster currently being served. The cycle publishes a fully-built Response and
// readers take it whole, so a single pointer swap is all the synchronization needed and no
// reader can observe a half-updated list.
type Store struct {
	current atomic.Pointer[published]
}

// NewStore seeds the store with a roster to serve before the first probe cycle finishes.
func NewStore(initial *Response) *Store {
	s := &Store{}
	s.Publish(initial)
	return s
}

// Current returns the full roster, diagnostics included.
func (s *Store) Current() *Response { return s.current.Load().full }

// Lean returns the consumer view, with the per-location transport URL only when asked for.
func (s *Store) Lean(includeURL bool) *LeanResponse {
	current := s.current.Load()
	if includeURL {
		return current.leanURL
	}
	return current.lean
}

// Publish replaces the served roster. The lean view is derived once here rather than per
// request, since publishes are once a cycle and reads are more frequent.
func (s *Store) Publish(response *Response) {
	s.current.Store(&published{
		full:    response,
		lean:    response.Lean(false),
		leanURL: response.Lean(true),
	})
}
