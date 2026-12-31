package worker

import (
	"strings"
	"testing"
)

// The rollout service on PDX splits the name at the spaces.
func TestConnectionNameHasThreeParts(t *testing.T) {
	for _, location := range []string{"KIX", "TPE - HiNet"} {
		if parts := strings.Fields(connectionName(location)); len(parts) != 3 || parts[0] != "adp-worker" || parts[2] != Build {
			t.Errorf("%q: %q", location, parts)
		}
	}
}
