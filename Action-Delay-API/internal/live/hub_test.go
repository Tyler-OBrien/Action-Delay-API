package live

import (
	"bufio"
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/klauspost/compress/zstd"
	"github.com/nats-io/nats.go"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/testutil"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"action-delay-api/internal/db"
	"action-delay-api/internal/names"
)

func newHub() *Hub {
	return NewHub(names.Fixed([]db.JobNamesRow{{InternalJobName: "worker", JobName: "Worker Script Delay Job", JobType: "CloudflareDelay"}}, nil), NewPlaces(), prometheus.NewRegistry())
}

// start serves the topic that is the path.
func start(t *testing.T) (*Hub, string) {
	hub := newHub()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !hub.Serve(w, r, r.URL.Path[1:]) {
			w.WriteHeader(http.StatusServiceUnavailable)
		}
	}))
	t.Cleanup(server.Close)
	return hub, server.URL
}

type visit struct {
	*http.Response
	lines *bufio.Reader
	leave context.CancelFunc
}

func connect(t *testing.T, url, address string) visit {
	ctx, leave := context.WithCancel(t.Context())
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	require.NoError(t, err)
	request.Header.Set("CF-Connecting-IP", address)
	response, err := http.DefaultClient.Do(request)
	require.NoError(t, err)
	t.Cleanup(func() { leave(); response.Body.Close() })
	v := visit{response, bufio.NewReader(response.Body), leave}
	if response.StatusCode == http.StatusOK {
		assert.Equal(t, "retry: 5000", v.event(t))
	}
	return v
}

// event reads the lines up to the next empty one.
func (v visit) event(t *testing.T) string {
	var lines []string
	for {
		line, err := v.lines.ReadString('\n')
		require.NoError(t, err)
		if line == "\n" {
			return strings.Join(lines, "\n")
		}
		lines = append(lines, strings.TrimSuffix(line, "\n"))
	}
}

// recorder is the old hub: it keeps what it was told.
type recorder []string

func (r *recorder) Publish(group, target, subject string, _ any) {
	*r = append(*r, group+" "+target+" "+subject)
}

func TestUpdates(t *testing.T) {
	hub, url := start(t)
	old := &recorder{}
	job, jobType := connect(t, url+"/job_worker", ""), connect(t, url+"/type_CloudflareDelay", "")
	assert.Equal(t, "text/event-stream", job.Header.Get("Content-Type"))
	assert.Equal(t, "no", job.Header.Get("X-Accel-Buffering"))

	hub.relay(&nats.Msg{Subject: "jobs.other", Data: []byte(`{"JobName":"other","Status":"Pending"}`)}, old)
	hub.relay(&nats.Msg{Subject: "jobs.worker.AMS", Data: []byte(`{"JobName":"worker","LocationName":"AMS","RunLength":812}`)}, old)
	encoder, err := zstd.NewWriter(nil, zstd.WithEncoderDict(dictionary))
	require.NoError(t, err)
	hub.relay(&nats.Msg{Subject: "jobs.worker", Header: nats.Header{"Comp": {"1"}},
		Data: encoder.EncodeAll([]byte(`{"JobName":"worker","Status":"Two\nlines","RunLength":812,"RunTime":"2026-12-26T10:00:00.5Z"}`), nil)}, old)

	const update = "event: job\n" + `data: {"jobName":"worker","status":"Two\nlines","runLength":812,"runTime":"2026-12-26T10:00:00.5Z"}`
	assert.Equal(t, "event: location\n"+`data: {"jobName":"worker","locationName":"AMS","status":null,"runLength":812,"runTime":null}`, job.event(t))
	assert.Equal(t, update, job.event(t))
	assert.Equal(t, update, jobType.event(t), "locations only go to those who follow the job")
	assert.Equal(t, recorder{"job_other ReceiveJobUpdate jobs.other", "all_jobs ReceiveJobUpdate jobs.other",
		"job_worker ReceiveLocationUpdate jobs.worker.AMS",
		"job_worker ReceiveJobUpdate jobs.worker", "type_CloudflareDelay ReceiveJobUpdate jobs.worker", "all_jobs ReceiveJobUpdate jobs.worker"}, *old)
}

// Without a sign of life the servers in between end the answer.
func TestQuiet(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		ctx, leave := context.WithCancel(t.Context())
		answer, left := httptest.NewRecorder(), make(chan struct{})
		go func() {
			newHub().Serve(answer, httptest.NewRequestWithContext(ctx, http.MethodGet, "/", nil), "job_worker")
			close(left)
		}()
		time.Sleep(2*quietFor + time.Second)
		leave()
		<-left
		assert.Equal(t, "retry: 5000\n\n:\n\n:\n\n", answer.Body.String())
	})
}

// A visitor who stops reading must be disconnected and must not hold back the others.
func TestSlowVisitor(t *testing.T) {
	hub, url := start(t)
	connect(t, url+"/job_worker", "")
	good := connect(t, url+"/job_worker", "")
	update := JobUpdate{JobName: strings.Repeat("x", 10_000)}
	for range 5000 { // 50 MB, more than the network buffers take
		hub.Publish("job_worker", "job", update)
		good.event(t)
	}
	assert.EqualValues(t, 1, testutil.ToFloat64(hub.slow))
}

func TestClose(t *testing.T) {
	hub, url := start(t)
	v := connect(t, url+"/job_worker", "192.0.2.1")
	hub.Close()
	_, err := v.lines.ReadByte()
	assert.Error(t, err)
	require.Eventually(t, func() bool { return testutil.ToFloat64(hub.visitors) == 0 }, 5*time.Second, 10*time.Millisecond)
	assert.Empty(t, hub.topics)
	require.Eventually(t, func() bool { hub.places.mu.Lock(); defer hub.places.mu.Unlock(); return len(hub.places.byAddress) == 0 }, 5*time.Second, 10*time.Millisecond)
}

// One address can't take every place, and a place is free again when its visitor leaves.
func TestPlaces(t *testing.T) {
	hub, url := start(t)
	first := connect(t, url, "192.0.2.1")
	for range maxPerAddress - 1 {
		require.Equal(t, http.StatusOK, connect(t, url, "192.0.2.1").StatusCode)
	}
	assert.Equal(t, http.StatusServiceUnavailable, connect(t, url, "192.0.2.1").StatusCode)
	assert.Equal(t, http.StatusOK, connect(t, url, "192.0.2.2").StatusCode, "another address has its own places")
	for range maxPerAddress + 1 {
		require.Equal(t, http.StatusOK, connect(t, url, "").StatusCode, "visitors of another CDN share its addresses")
	}

	first.leave()
	require.Eventually(t, func() bool { return connect(t, url, "192.0.2.1").StatusCode == http.StatusOK }, 5*time.Second, 20*time.Millisecond)

	hub.places.mu.Lock()
	hub.places.taken = maxVisitors
	hub.places.mu.Unlock()
	assert.Equal(t, http.StatusServiceUnavailable, connect(t, url, "192.0.2.3").StatusCode, "the server is full")
}

func TestVisitorAddress(t *testing.T) {
	for header, want := range map[string]string{
		"192.0.2.1":         "192.0.2.1",
		"::ffff:192.0.2.1":  "192.0.2.1",
		"2001:db8:1:2:3::4": "2001:db8:1::/56",
		"2001:db8:1:ff::1":  "2001:db8:1::/56",
		"2001:db8:1:100::1": "2001:db8:1:100::/56",
		"fe80::1%eth0":      "fe80::/56",
		"":                  "",
		"unknown":           "",
	} {
		r := httptest.NewRequest(http.MethodGet, "/", nil)
		r.Header.Set("CF-Connecting-IP", header)
		r.Header.Set("X-Real-IP", "198.51.100.1") // another CDN's server, which many visitors share
		assert.Equal(t, want, visitorAddress(r), header)
	}
}
