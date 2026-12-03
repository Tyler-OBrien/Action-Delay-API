package roster

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"time"
)

// StateFile persists hysteresis counters between restarts.
type StateFile struct {
	path   string
	maxAge time.Duration
	now    func() time.Time
	log    *slog.Logger
}

// NewStateFile returns a repository over path. maxAge bounds how old a snapshot may be
// before it is treated as useless.
func NewStateFile(path string, maxAge time.Duration, log *slog.Logger) *StateFile {
	return &StateFile{path: path, maxAge: maxAge, now: time.Now, log: log}
}

// Path is where the snapshot lives.
func (s *StateFile) Path() string { return s.path }

// Load returns the persisted state, or nil to start cold. Every failure mode - missing,
// corrupt, stale - is a cold start rather than an error: the service can always rebuild the
// state by probing, so refusing to run would be strictly worse.
func (s *StateFile) Load() *State {
	data, err := os.ReadFile(s.path)
	if err != nil {
		if !os.IsNotExist(err) {
			s.log.Warn("could not read roster state, starting cold", "path", s.path, "err", err)
		}
		return nil
	}

	var state State
	if err := json.Unmarshal(data, &state); err != nil {
		s.log.Error("roster state is corrupt, starting cold", "path", s.path, "err", err)
		return nil
	}
	if state.Locations == nil {
		state.Locations = make(map[string]*LocationState)
	}

	if age := s.now().UTC().Sub(state.SavedAtUtc); age > s.maxAge {
		s.log.Warn("roster state is too old to trust, starting cold",
			"path", s.path, "age", age.Round(time.Second), "maxAge", s.maxAge)
		return nil
	}

	s.log.Info("restored roster state", "path", s.path, "locations", len(state.Locations))
	return &state
}

// Save writes the snapshot atomically: a crash mid-write must not leave a half-parsed file
// that would then be discarded as corrupt.
func (s *StateFile) Save(state *State) error {
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return fmt.Errorf("create state directory: %w", err)
	}

	data, err := json.MarshalIndent(state, "", "  ")
	if err != nil {
		return fmt.Errorf("marshal roster state: %w", err)
	}

	temp := s.path + ".tmp"
	if err := os.WriteFile(temp, data, 0o644); err != nil {
		return fmt.Errorf("write roster state: %w", err)
	}
	if err := os.Rename(temp, s.path); err != nil {
		_ = os.Remove(temp)
		return fmt.Errorf("replace roster state: %w", err)
	}
	return nil
}
