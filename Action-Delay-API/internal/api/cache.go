package api

import (
	"context"
	"sync"
	"time"

	"golang.org/x/sync/singleflight"
)

// cache keeps the answers to the few expensive questions for a while. Its keys are names that
// exist, so it can't grow without limit.
type cache struct {
	entries sync.Map // key to cached
	group   singleflight.Group
}

type cached struct {
	value  any
	loaded time.Time
}

// remember returns the kept value, or loads it. However many callers wait, it is loaded once.
// A value older than keep, but not older than stale, is returned as it is while a new one is
// loaded for the next caller, so that nobody waits for it.
func remember[T any](ctx context.Context, c *cache, key string, keep, stale time.Duration, load func(context.Context) (T, error)) (T, error) {
	entry, kept := c.entries.Load(key)
	if kept && time.Since(entry.(cached).loaded) < keep {
		return entry.(cached).value.(T), nil
	}
	// The others still want the value when the caller who started this leaves.
	loading := c.group.DoChan(key, func() (any, error) {
		value, err := load(context.WithoutCancel(ctx))
		if err == nil {
			c.entries.Store(key, cached{value, time.Now()})
		}
		return value, err
	})
	if kept && time.Since(entry.(cached).loaded) < stale {
		return entry.(cached).value.(T), nil
	}
	var none T
	select {
	case <-ctx.Done():
		return none, ctx.Err()
	case result := <-loading:
		if result.Err != nil {
			return none, result.Err
		}
		return result.Val.(T), nil
	}
}
