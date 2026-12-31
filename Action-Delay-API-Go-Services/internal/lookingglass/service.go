package lookingglass

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/netip"
	"slices"
	"strings"
	"sync"
	"time"
)

// Service starts runs and keeps their results for a while, all in memory.
type Service struct {
	fleet     *Fleet
	asker     Asker
	logger    *slog.Logger
	metrics   *metrics
	block     blockList
	blocked   []string // the same addresses as text, for the workers
	publicURL string
	off       bool
	queries   chan struct{} // a place for each GraphQL query being worked on

	mu     sync.Mutex // everything below
	limits *limiter
	runs   map[string]*Run
	recent map[string]*Run // the latest run of each distinct request
	oldest []*Run          // in the order they were made
	stored int64
}

// Run is one request and its results so far.
type Run struct {
	ID        string
	Request   Request
	Created   time.Time
	Locations []Location

	key    string
	client netip.Prefix
	// counted, under Service.mu, says the run is over and its size is part of Service.stored.
	counted bool

	mu       sync.Mutex // everything below
	results  []Result   // one per location, in their order
	finished []int      // indexes into results, in the order they came in
	changed  chan struct{}
	size     int64 // roughly the memory it takes
}

// RunView is a run as the API shows it.
type RunView struct {
	ID  string `json:"id"`
	URL string `json:"url"`
	Request
	CreatedAt time.Time `json:"createdAt"`
	ExpiresAt time.Time `json:"expiresAt"`
	Complete  bool      `json:"complete"`
	Summary   Summary   `json:"summary"`
	Results   []Result  `json:"results"`
}

// Summary covers the results that are in.
type Summary struct {
	Locations int     `json:"locations"`
	OK        int     `json:"ok"`
	Failed    int     `json:"failed"`
	Fastest   float64 `json:"fastest,omitempty"`
	Median    float64 `json:"median,omitempty"`
	Slowest   float64 `json:"slowest,omitempty"`
}

// Start checks a request against the rules and limits and sets it going. When the same thing was
// asked for a moment ago the earlier run is returned instead, which costs nobody anything.
func (s *Service) Start(client netip.Addr, req Request) (*Run, error) {
	run, err := s.start(client, req)
	var refusal *Error
	if errors.As(err, &refusal) {
		s.metrics.refused.WithLabelValues(refusal.Code).Inc()
		s.logger.Info("Refused", "client", client, "code", refusal.Code, "type", clip(req.Type, 10), "target", clip(req.Target, 200))
	}
	return run, err
}

func (s *Service) start(client netip.Addr, req Request) (*Run, error) {
	if s.off {
		return nil, &Error{Status: http.StatusServiceUnavailable, Code: "disabled", Message: "Checks are turned off at the moment"}
	}
	clean, host, err := normalize(req)
	if err != nil {
		return nil, err
	}
	if err := s.block.check(host); err != nil {
		return nil, err
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	locations, asked, err := s.fleet.pick(req.Locations, clean.IPVersion, func(code string) bool { return !s.limits.spentOut(now, code) })
	if err != nil {
		return nil, err
	}
	clean.Locations = asked
	key := fmt.Sprintf("%+v", clean)
	if last := s.recent[key]; last != nil && now.Sub(last.Created) < reuseFor {
		s.metrics.runs.WithLabelValues(clean.Type, "reused").Inc()
		return last, nil
	}
	clientBlock := clientKey(client)
	begin, refusal := s.limits.take(now, clientBlock, targetKey(host), len(locations))
	if refusal != nil {
		return nil, refusal
	}

	run := &Run{ID: strings.ToLower(rand.Text()[:16]), Request: clean, Created: now, Locations: locations, key: key, client: clientBlock,
		results: make([]Result, len(locations)), changed: make(chan struct{}),
		size: int64(len(clean.Target) + len(key) + 1024)} // the key holds the target once more
	for i, l := range locations {
		run.results[i] = Result{Location: l.Code, Status: statusPending}
	}
	s.runs[run.ID], s.recent[key] = run, run
	s.oldest = append(s.oldest, run)
	s.metrics.runs.WithLabelValues(clean.Type, "started").Inc()
	s.logger.Info("Run", "id", run.ID, "client", client, "type", clean.Type, "target", clean.Target, "locations", len(locations))
	go s.execute(run, begin)
	return run, nil
}

// execute asks each location in turn, testInterval apart, and does not wait for one before asking
// the next. A caller that goes away does not stop it: others may have been given the same run.
func (s *Service) execute(run *Run, begin time.Time) {
	var tests sync.WaitGroup
	for i, l := range run.Locations {
		time.Sleep(time.Until(begin.Add(time.Duration(i) * testInterval)))
		tests.Go(func() {
			ctx, cancel := context.WithTimeout(context.Background(), workerTimeout)
			defer cancel()
			result, received, err := probe(ctx, s.asker, run.Request, l, s.blocked)
			if errors.Is(err, errNoRules) {
				s.fleet.distrust(l.Code)
			}
			outcome := result.Status
			if result.Error != nil {
				outcome = result.Error.Kind
			}
			s.metrics.tests.WithLabelValues(run.Request.Type, l.Code, outcome).Inc()
			s.metrics.bytes.WithLabelValues(l.Code).Add(float64(received))
			s.mu.Lock()
			s.limits.received(time.Now(), l.Code, received)
			s.mu.Unlock()
			run.finish(i, result)
		})
	}
	tests.Wait()
	s.mu.Lock()
	defer s.mu.Unlock()
	s.limits.finished(run.client)
	if s.runs[run.ID] == run {
		s.stored += run.size
		run.counted = true
	}
	s.sweep(time.Now())
}

// sweep drops runs that are too old, and the oldest finished ones when results take too much
// memory. The caller holds s.mu.
func (s *Service) sweep(now time.Time) {
	for len(s.oldest) > 0 {
		run := s.oldest[0]
		if now.Sub(run.Created) < keepFor && (s.stored <= maxStored || !run.counted) {
			break
		}
		s.oldest[0] = nil
		s.oldest = s.oldest[1:]
		delete(s.runs, run.ID)
		if s.recent[run.key] == run {
			delete(s.recent, run.key)
		}
		if run.counted {
			s.stored -= run.size
		}
	}
	s.limits.sweep(now)
}

// Sweep keeps memory in check while nobody runs anything, until ctx ends.
func (s *Service) Sweep(ctx context.Context) {
	ticker := time.NewTicker(time.Minute)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			s.mu.Lock()
			s.sweep(time.Now())
			s.mu.Unlock()
		}
	}
}

// Find returns a run that is still kept.
func (s *Service) Find(id string) (*Run, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if run := s.runs[id]; run != nil && time.Since(run.Created) < keepFor {
		return run, nil
	}
	return nil, &Error{Status: http.StatusNotFound, Code: "not_found", Message: "That result is gone; results are kept for an hour"}
}

func (r *Run) finish(i int, result Result) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.results[i] = result
	r.finished = append(r.finished, i)
	r.size += result.size()
	close(r.changed)
	r.changed = make(chan struct{})
}

// Complete says whether every location is done.
func (r *Run) Complete() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return len(r.finished) == len(r.results)
}

// after returns the results that came in after the first n, whether that is all of them, and a
// channel that closes when there are more.
func (r *Run) after(n int) (news []Result, complete bool, changed <-chan struct{}) {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, i := range r.finished[n:] {
		news = append(news, r.results[i])
	}
	return news, len(r.finished) == len(r.results), r.changed
}

// Wait returns when every location is done or ctx ends.
func (r *Run) Wait(ctx context.Context) error {
	for {
		_, complete, changed := r.after(0)
		if complete {
			return nil
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-changed:
		}
	}
}

func (s *Service) view(r *Run) RunView {
	r.mu.Lock()
	defer r.mu.Unlock()
	v := RunView{ID: r.ID, URL: s.publicURL + "/r/" + r.ID, Request: r.Request, CreatedAt: r.Created.UTC().Truncate(time.Millisecond),
		Complete: len(r.finished) == len(r.results), Results: slices.Clone(r.results)}
	v.ExpiresAt = v.CreatedAt.Add(keepFor)
	v.Summary = summarize(v.Results)
	return v
}

func summarize(results []Result) Summary {
	sum := Summary{Locations: len(results)}
	var times []float64
	for _, r := range results {
		switch r.Status {
		case statusOK:
			sum.OK++
			times = append(times, r.Ms)
		case statusFailed:
			sum.Failed++
		}
	}
	if n := len(times); n > 0 {
		slices.Sort(times)
		sum.Fastest, sum.Slowest = times[0], times[n-1]
		sum.Median = (times[(n-1)/2] + times[n/2]) / 2
	}
	return sum
}
