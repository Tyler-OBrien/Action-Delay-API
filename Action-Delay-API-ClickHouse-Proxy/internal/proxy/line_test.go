package proxy

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"adp-proxy/internal/gql"
)

// refuse answers as ClickHouse does when it ends a question.
func refuse(w http.ResponseWriter, code string) {
	w.Header().Set("X-ClickHouse-Exception-Code", code)
	w.WriteHeader(http.StatusInternalServerError)
}

// Many questions at once all run at once.
func TestSmallQuestionsNeverWait(t *testing.T) {
	const many = 50
	var now atomic.Int32
	all := make(chan struct{})
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if now.Add(1) == many {
			close(all)
		}
		select {
		case <-all:
			_, _ = w.Write([]byte(`{"data":[]}`))
		case <-time.After(10 * time.Second):
			refuse(w, "0")
		}
	}))
	defer up.Close()
	p := newTestExecutor(t, up.URL)

	var group sync.WaitGroup
	for range many {
		group.Go(func() {
			if _, err := p.Query(t.Context(), gql.Question{Read: io.ReadAll}); err != nil {
				t.Errorf("not all at once: %v", err)
			}
		})
	}
	group.Wait()
}

// Large questions, more than there are places, must not keep a small one waiting.
func TestLargeQuestionsGoToTheirOwnLine(t *testing.T) {
	for _, code := range []string{codeMemory, codeTimeout} {
		release, now, most := make(chan struct{}), atomic.Int32{}, atomic.Int32{}
		up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if sql, _ := io.ReadAll(r.Body); string(sql) == "large" {
				if r.URL.Query().Has("max_memory_usage") {
					refuse(w, code)
					return
				}
				n := now.Add(1)
				defer now.Add(-1)
				for m := most.Load(); n > m && !most.CompareAndSwap(m, n); m = most.Load() {
				}
				<-release
			}
			_, _ = w.Write([]byte(`{"data":[]}`))
		}))
		p := newTestExecutor(t, up.URL)
		ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)

		var all sync.WaitGroup
		for range 8 * p.cfg.GraphQL.LargeAtOnce {
			all.Go(func() {
				if _, err := p.Query(ctx, gql.Question{SQL: "large", Read: io.ReadAll}); err != nil {
					t.Errorf("code %s, a large question: %v", code, err)
				}
			})
		}
		want := int32(p.cfg.GraphQL.LargeAtOnce)
		for now.Load() < want && ctx.Err() == nil {
			time.Sleep(time.Millisecond)
		}
		small, stop := context.WithTimeout(ctx, 2*time.Second)
		if _, err := p.Query(small, gql.Question{SQL: "small", Read: io.ReadAll}); err != nil {
			t.Errorf("code %s, a small question while large ones run: %v", code, err)
		}
		stop()
		close(release)
		all.Wait()
		if most.Load() != want {
			t.Errorf("code %s: %d large questions at once, want %d", code, most.Load(), want)
		}
		cancel()
		up.Close()
	}
}

func TestWaitingEndsWithTheRequest(t *testing.T) {
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { refuse(w, codeMemory) }))
	defer up.Close()
	p := newTestExecutor(t, up.URL)
	for range cap(p.large.places) {
		p.large.places <- struct{}{}
	}
	ctx, cancel := context.WithTimeout(t.Context(), 200*time.Millisecond)
	defer cancel()
	if _, err := p.Query(ctx, gql.Question{Read: io.ReadAll}); !errors.Is(err, gql.ErrBusy) {
		t.Errorf("got %v, want %v", err, gql.ErrBusy)
	}
}

// While ClickHouse has no memory left, a question is asked again, for as long as the visitor waits.
func TestAsksAgainWhenClickHouseIsFull(t *testing.T) {
	var asked, full atomic.Int32
	up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if asked.Add(1) <= full.Load() {
			refuse(w, codeMemory)
			_, _ = w.Write([]byte("Code: 241. DB::Exception: (total) memory limit exceeded: would use 4.50 GiB"))
			return
		}
		_, _ = w.Write([]byte(`{"data":[]}`))
	}))
	defer up.Close()
	p := newTestExecutor(t, up.URL)
	full.Store(2)
	if _, err := p.Query(t.Context(), gql.Question{Read: io.ReadAll}); err != nil || asked.Load() != 3 {
		t.Errorf("full twice: got %v after %d tries, want an answer after 3", err, asked.Load())
	}
	full.Store(1000)
	ctx, cancel := context.WithTimeout(t.Context(), 100*time.Millisecond)
	defer cancel()
	if _, err := p.Query(ctx, gql.Question{Read: io.ReadAll}); !errors.Is(err, gql.ErrBusy) {
		t.Errorf("always full: got %v, want %v", err, gql.ErrBusy)
	}
}

func TestVisitorsLearnWhyClickHouseEndedIt(t *testing.T) {
	for code, want := range map[string]error{codeTooManyGroups: gql.ErrTooManyRows, codeTooManyRows: gql.ErrTooManyRows, codeTimeout: gql.ErrTooSlow, codeMemory: errUpstream, "60": errUpstream} {
		up := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { refuse(w, code) }))
		if _, err := newTestExecutor(t, up.URL).Query(t.Context(), gql.Question{MaxRows: 5, Read: io.ReadAll}); !errors.Is(err, want) {
			t.Errorf("code %s: got %v, want %v", code, err, want)
		}
		up.Close()
	}
}
