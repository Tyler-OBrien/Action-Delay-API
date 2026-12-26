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
	value any
	until time.Time
}

// remember returns the kept value, or loads it. However many callers wait, it is loaded once.
func remember[T any](ctx context.Context, c *cache, key string, keep time.Duration, load func(context.Context) (T, error)) (T, error) {
	if entry, ok := c.entries.Load(key); ok && time.Now().Before(entry.(cached).until) {
		return entry.(cached).value.(T), nil
	}
	// The others still want the value when the caller who started this leaves.
	loading := c.group.DoChan(key, func() (any, error) {
		value, err := load(context.WithoutCancel(ctx))
		if err == nil {
			c.entries.Store(key, cached{value, time.Now().Add(keep)})
		}
		return value, err
	})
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
