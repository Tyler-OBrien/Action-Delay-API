package roster_test

import (
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"action-delay-api-healthchecks/v2/internal/config"
	"action-delay-api-healthchecks/v2/internal/roster"
)

var discardLog = slog.New(slog.NewTextHandler(io.Discard, nil))

func newStateFile(t *testing.T) *roster.StateFile {
	t.Helper()
	return roster.NewStateFile(filepath.Join(t.TempDir(), "state", "roster-state.json"), time.Hour, discardLog)
}

func TestStateFile_RoundTripsEveryField(t *testing.T) {
	repo := newStateFile(t)
	at := time.Date(2026, 7, 25, 12, 0, 0, 0, time.UTC)

	state := roster.NewState()
	state.SavedAtUtc = time.Now().UTC()
	state.BreakOpenActive = true
	state.BreakOpenSinceUtc = &at
	state.BreakOpenLastAlertUtc = &at
	state.Locations["lis"] = &roster.LocationState{
		Disabled:          true,
		AdvertisedNetType: netPtr(config.NetIPv6),
		SinceUtc:          &at,
		AlertedState:      roster.CanonicalV6Only,
		LastAlertUtc:      &at,
		IPv4: roster.FamilyState{
			Up: false, ConsecutiveFailures: 7, ConsecutiveSuccess: 0,
			LastError: strPtr("tyler: timeout"), WonBy: strPtr("tyler"), LastSuccessUtc: &at,
		},
		IPv6: roster.FamilyState{Up: true, ConsecutiveSuccess: 3, WonBy: strPtr("bunny")},
	}

	require.NoError(t, repo.Save(state))

	loaded := repo.Load()
	require.NotNil(t, loaded)
	assert.True(t, loaded.BreakOpenActive)
	require.NotNil(t, loaded.BreakOpenSinceUtc)
	assert.Equal(t, at, loaded.BreakOpenSinceUtc.UTC())
	require.NotNil(t, loaded.BreakOpenLastAlertUtc)
	assert.Equal(t, at, loaded.BreakOpenLastAlertUtc.UTC())

	lis, ok := loaded.Get("LIS")
	require.True(t, ok, "lookup is case-insensitive")
	assert.True(t, lis.Disabled)
	assert.Equal(t, config.NetIPv6, *lis.AdvertisedNetType)
	assert.Equal(t, roster.CanonicalV6Only, lis.AlertedState)
	require.NotNil(t, lis.LastAlertUtc)
	assert.Equal(t, at, lis.LastAlertUtc.UTC())
	assert.False(t, lis.IPv4.Up)
	assert.Equal(t, 7, lis.IPv4.ConsecutiveFailures)
	assert.Equal(t, "tyler: timeout", *lis.IPv4.LastError)
	assert.Equal(t, "bunny", *lis.IPv6.WonBy)
	assert.Equal(t, 3, lis.IPv6.ConsecutiveSuccess)
}

func TestStateFile_LoadWithNoSnapshotStartsCold(t *testing.T) {
	assert.Nil(t, newStateFile(t).Load())
}

func TestStateFile_StaleSnapshotIsRejected(t *testing.T) {
	// A snapshot from hours ago describes a fleet that has since changed; probing afresh is
	// better than restoring counters that no longer mean anything.
	repo := newStateFile(t)

	state := roster.NewState()
	state.SavedAtUtc = time.Now().UTC().Add(-3 * time.Hour)
	state.Locations["lis"] = &roster.LocationState{Disabled: true}
	require.NoError(t, repo.Save(state))

	assert.Nil(t, repo.Load())
}

func TestStateFile_CorruptSnapshotStartsColdInsteadOfFailing(t *testing.T) {
	repo := newStateFile(t)
	require.NoError(t, os.MkdirAll(filepath.Dir(repo.Path()), 0o755))
	require.NoError(t, os.WriteFile(repo.Path(), []byte("{ this is not json"), 0o644))

	assert.Nil(t, repo.Load())
}

func TestStateFile_SaveCreatesTheDirectoryAndLeavesNoTempFile(t *testing.T) {
	repo := newStateFile(t)

	state := roster.NewState()
	state.SavedAtUtc = time.Now().UTC()
	require.NoError(t, repo.Save(state))

	assert.FileExists(t, repo.Path())
	_, err := os.Stat(repo.Path() + ".tmp")
	assert.True(t, os.IsNotExist(err), "the temp file must be renamed away, not left behind")
}

func TestStateFile_SaveOverwrites(t *testing.T) {
	repo := newStateFile(t)

	first := roster.NewState()
	first.SavedAtUtc = time.Now().UTC()
	first.Locations["lis"] = &roster.LocationState{Disabled: true}
	require.NoError(t, repo.Save(first))

	second := roster.NewState()
	second.SavedAtUtc = time.Now().UTC()
	second.Locations["lis"] = &roster.LocationState{Disabled: false}
	require.NoError(t, repo.Save(second))

	loaded := repo.Load()
	require.NotNil(t, loaded)
	lis, ok := loaded.Get("lis")
	require.True(t, ok)
	assert.False(t, lis.Disabled)
}

func TestState_CloneIsDeep(t *testing.T) {
	// The break-open rail discards a whole evaluated state and keeps the previous one, which
	// only freezes the counters if the copy shares nothing with the original.
	at := time.Now().UTC()
	original := roster.NewState()
	original.BreakOpenSinceUtc = &at
	original.Locations["lis"] = &roster.LocationState{
		SinceUtc:          &at,
		AdvertisedNetType: netPtr(config.NetIPv4),
		IPv4:              roster.FamilyState{Up: true, ConsecutiveFailures: 1},
	}

	clone := original.Clone()
	lis, ok := clone.Get("lis")
	require.True(t, ok)
	lis.IPv4.ConsecutiveFailures = 99
	lis.Disabled = true
	*lis.AdvertisedNetType = config.NetIPv6

	source, _ := original.Get("lis")
	assert.Equal(t, 1, source.IPv4.ConsecutiveFailures)
	assert.False(t, source.Disabled)
	assert.Equal(t, config.NetIPv4, *source.AdvertisedNetType)
}

func TestState_CloneDeepCopiesFamilyPointers(t *testing.T) {
	// A shallow FamilyState copy shares these with the Response being served to HTTP
	// readers, so writing through one would be a data race rather than a stale read.
	at := time.Now().UTC()
	original := roster.NewState()
	original.Locations["lis"] = &roster.LocationState{
		IPv4: roster.FamilyState{LastError: strPtr("boom"), WonBy: strPtr("tyler"), LastSuccessUtc: &at},
	}

	clone := original.Clone()
	lis, ok := clone.Get("lis")
	require.True(t, ok)
	source, _ := original.Get("lis")

	assert.NotSame(t, source.IPv4.LastError, lis.IPv4.LastError)
	assert.NotSame(t, source.IPv4.WonBy, lis.IPv4.WonBy)
	assert.NotSame(t, source.IPv4.LastSuccessUtc, lis.IPv4.LastSuccessUtc)
}

func TestStore_PublishSwapsTheServedRoster(t *testing.T) {
	initial := &roster.Response{Status: roster.StatusWarming}
	store := roster.NewStore(initial)
	assert.Same(t, initial, store.Current())

	next := &roster.Response{Status: roster.StatusHealthy}
	store.Publish(next)
	assert.Same(t, next, store.Current())
}
