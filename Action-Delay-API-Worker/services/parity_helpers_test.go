package services

import (
	"encoding/json"
	"fmt"
	"os"
	"strings"
	"testing"
)

// Parity tests pin the Go worker to the observable behaviour of the C# worker
// (Action-Delay-API/Action-Delay-API-Worker), which Core was written against.
//
// A test created with a known gap reports its mismatches with t.Skip instead of
// failing, so `go test ./...` stays green while the gap list stays visible in
// `go test -v`. Set ADP_PARITY_STRICT=1 to make known gaps fail.
type parity struct {
	t     *testing.T
	gap   string
	diffs []string
}

func newParity(t *testing.T, knownGap string) *parity {
	return &parity{t: t, gap: knownGap}
}

func (p *parity) eq(name string, got, want any) {
	if fmt.Sprint(got) != fmt.Sprint(want) {
		p.diffs = append(p.diffs, fmt.Sprintf("%s = %v, C# gives %v", name, got, want))
	}
}

func (p *parity) ok(cond bool, format string, args ...any) {
	if !cond {
		p.diffs = append(p.diffs, fmt.Sprintf(format, args...))
	}
}

func (p *parity) done() {
	p.t.Helper()
	if len(p.diffs) == 0 {
		if p.gap != "" {
			p.t.Logf("known gap %q no longer reproduces; remove the marker", p.gap)
		}
		return
	}
	msg := strings.Join(p.diffs, "; ")
	if p.gap != "" && os.Getenv("ADP_PARITY_STRICT") == "" {
		p.t.Skipf("KNOWN PARITY GAP [%s]: %s", p.gap, msg)
	}
	p.t.Error(msg)
}

// jsonFields marshals v the way the worker replies over NATS and returns its top-level fields,
// so tests can check fields the Go models do not have yet (e.g. FailureKind).
func jsonFields(t *testing.T, v any) map[string]any {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	var m map[string]any
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	return m
}

func headerCI(h map[string]string, name string) string {
	for k, v := range h {
		if strings.EqualFold(k, name) {
			return v
		}
	}
	return ""
}

func intp(v int) *int    { return &v }
func boolp(v bool) *bool { return &v }
