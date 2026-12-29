package chsync

import "sync"

// rowsRemembered is per table. It has to cover the rows that arrive during a few ack waits: at most
// about 8,000 a minute.
const rowsRemembered = 50_000

// Memory holds the ids of the rows that went in last. NATS delivers a row again when its
// acknowledgement was lost, for example because NATS restarted; without this it would go in twice.
type Memory struct {
	mu           sync.Mutex
	half         int
	newer, older map[string]struct{}
}

// NewMemory returns a Memory of the last rows ids, or up to half of them fewer.
func NewMemory(rows int) *Memory {
	return &Memory{half: rows / 2, newer: map[string]struct{}{}}
}

// Add remembers an id. When the newer half is full, the older half is forgotten.
func (m *Memory) Add(id string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if len(m.newer) >= m.half {
		m.older, m.newer = m.newer, make(map[string]struct{}, m.half)
	}
	m.newer[id] = struct{}{}
}

// Has reports whether an id is remembered.
func (m *Memory) Has(id string) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	_, newer := m.newer[id]
	_, older := m.older[id]
	return newer || older
}
