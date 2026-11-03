package metrics

import (
	"fmt"
	"testing"
)

func TestHostLabeler_CapsAndFoldsIntoOther(t *testing.T) {
	l := &hostLabeler{counts: map[string]uint64{}, labeled: map[string]bool{}}
	for i := 0; i < maxLabeledHosts; i++ {
		if got := l.label(fmt.Sprintf("h%d.example", i)); got != fmt.Sprintf("h%d.example", i) {
			t.Fatalf("host %d labeled %q before the cap", i, got)
		}
	}
	if got := l.label("one-too-many.example"); got != otherHost {
		t.Fatalf("host past the cap labeled %q, want %q", got, otherHost)
	}
	if got := l.label("H1.Example."); got != "h1.example" {
		t.Fatalf("normalized label = %q", got)
	}
	if got := l.label(""); got != otherHost {
		t.Fatalf("empty host labeled %q", got)
	}
}

func TestHostLabeler_RerankKeepsBusiestAndEvictsTheRest(t *testing.T) {
	var evicted []string
	l := &hostLabeler{counts: map[string]uint64{}, labeled: map[string]bool{}, onEvict: func(h string) { evicted = append(evicted, h) }}
	for i := 0; i < maxLabeledHosts; i++ {
		l.label(fmt.Sprintf("quiet%d", i)) // fills every slot with one request each
	}
	for i := 0; i < 5; i++ {
		l.label("busy") // past the cap: counted, but reported as _other for now
	}
	if got := l.label("busy"); got != otherHost {
		t.Fatalf("busy before rerank = %q", got)
	}

	l.rerank()

	if got := l.label("busy"); got != "busy" {
		t.Fatalf("busy after rerank = %q, want its own label", got)
	}
	if len(evicted) != 1 {
		t.Fatalf("evicted %v, want exactly one quiet host", evicted)
	}
	if len(l.labeled) > maxLabeledHosts {
		t.Fatalf("%d labeled hosts, cap is %d", len(l.labeled), maxLabeledHosts)
	}
}
