package live

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/klauspost/compress/zstd"
	"github.com/nats-io/nats.go"
	"github.com/prometheus/client_golang/prometheus"
	"github.com/prometheus/client_golang/prometheus/testutil"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
	"github.com/vmihailenco/msgpack/v5"

	"action-delay-api/internal/db"
	"action-delay-api/internal/names"
)

func start(t *testing.T) (*Hub, string) {
	hub := NewHub(names.Fixed([]db.JobNamesRow{
		{InternalJobName: "worker", JobName: "Worker Script Delay Job", JobType: "CloudflareDelay"},
		{InternalJobName: "@cf/meta/llama-3.1", JobName: "Llama", JobType: "AI"},
	}, nil), prometheus.NewRegistry())
	server := httptest.NewServer(http.HandlerFunc(hub.Connect))
	t.Cleanup(server.Close)
	return hub, server.URL
}

type visit struct {
	*testing.T
	connection *websocket.Conn
	binary     bool
}

func connect(t *testing.T, url, protocol string) visit {
	connection, _, err := websocket.Dial(t.Context(), url, &websocket.DialOptions{HTTPHeader: http.Header{"Origin": {"https://elsewhere.example"}}})
	require.NoError(t, err)
	t.Cleanup(func() { _ = connection.CloseNow() })
	v := visit{t, connection, protocol == "messagepack"}
	v.send(`{"protocol":"` + protocol + `","version":1}`)
	assert.Equal(t, "{}\x1e", string(v.receive()))
	return v
}

// send sends a JSON message, whatever the protocol: the handshake is always JSON.
func (v visit) send(text string) {
	require.NoError(v, v.connection.Write(v.Context(), websocket.MessageText, []byte(text+"\x1e")))
}

func (v visit) sendBinary(fields ...any) {
	body, err := msgpack.Marshal(fields)
	require.NoError(v, err)
	require.NoError(v, v.connection.Write(v.Context(), websocket.MessageBinary, append(binary.AppendUvarint(nil, uint64(len(body))), body...)))
}

func (v visit) receive() []byte {
	ctx, cancel := context.WithTimeout(v.Context(), 5*time.Second)
	defer cancel()
	kind, frame, err := v.connection.Read(ctx)
	require.NoError(v, err)
	assert.Equal(v, v.binary, kind == websocket.MessageBinary)
	return frame
}

func (v visit) receiveBinary() []any {
	frame := v.receive()
	size, prefix := binary.Uvarint(frame)
	require.EqualValues(v, len(frame)-prefix, size)
	var fields []any
	require.NoError(v, msgpack.Unmarshal(frame[prefix:], &fields))
	return fields
}

func TestJSON(t *testing.T) {
	hub, url := start(t)
	v := connect(t, url, "json")

	v.send(`{"type":1,"invocationId":"0","target":"SubscribeToJob","arguments":["WORKER"]}`)
	assert.JSONEq(t, `{"type":3,"invocationId":"0","result":null}`, strings.TrimSuffix(string(v.receive()), "\x1e"))
	v.send(`{"type":1,"invocationId":"1","target":"Nope","arguments":[]}`)
	assert.Contains(t, string(v.receive()), `"error":"Failed to invoke 'Nope'`)

	hub.relay(&nats.Msg{Subject: "jobs.other", Data: []byte(`{"JobName":"other"}`)})
	hub.relay(&nats.Msg{Subject: "jobs.worker", Data: []byte(`{"JobName":"worker","Status":"Pending","RunTime":"2026-12-26T10:00:00.5Z"}`)})
	assert.Equal(t, `{"type":1,"target":"ReceiveJobUpdate","arguments":["jobs.worker",`+
		`{"jobName":"worker","status":"Pending","runLength":null,"runTime":"2026-12-26T10:00:00.5Z"}]}`+"\x1e", string(v.receive()))
	hub.relay(&nats.Msg{Subject: "jobs.worker.AMS", Data: []byte(`{"JobName":"worker","LocationName":"AMS","RunLength":812}`)})
	assert.Contains(t, string(v.receive()), `"ReceiveLocationUpdate","arguments":["jobs.worker.AMS",{"jobName":"worker","locationName":"AMS"`)

	v.send(`{"type":1,"invocationId":"2","target":"UnsubscribeToJob","arguments":["worker"]}`)
	v.receive()
	hub.mu.RLock()
	assert.Empty(t, hub.groups)
	hub.mu.RUnlock()
}

// The website uses MessagePack.
func TestMessagePack(t *testing.T) {
	hub, url := start(t)
	v := connect(t, url, "messagepack")

	v.sendBinary(invocation, map[string]string{}, "0", "SubscribeToType", []any{"cloudflaredelay"})
	assert.Equal(t, []any{int8(3), map[string]any{}, "0", int8(3), nil}, v.receiveBinary())

	encoder, err := zstd.NewWriter(nil, zstd.WithEncoderDict(dictionary))
	require.NoError(t, err)
	hub.relay(&nats.Msg{Subject: "jobs.worker", Header: nats.Header{"Comp": {"1"}},
		Data: encoder.EncodeAll([]byte(`{"JobName":"worker","Status":"Deployed","RunLength":812,"RunTime":"2026-12-26T10:00:00Z"}`), nil)})
	fields := v.receiveBinary()
	require.Len(t, fields, 6)
	assert.Equal(t, []any{int8(1), map[string]any{}, nil, "ReceiveJobUpdate"}, fields[:4])
	arguments := fields[4].([]any)
	assert.Equal(t, "jobs.worker", arguments[0])
	update := arguments[1].(map[string]any)
	assert.Equal(t, "Deployed", update["Status"])
	assert.EqualValues(t, 812, update["RunLength"])
	assert.True(t, update["RunTime"].(time.Time).Equal(time.Date(2026, 12, 26, 10, 0, 0, 0, time.UTC)))
}

func TestRefusals(t *testing.T) {
	hub, url := start(t)
	response, err := http.Get(url)
	require.NoError(t, err)
	defer response.Body.Close()
	assert.Equal(t, http.StatusBadRequest, response.StatusCode)

	connection, _, err := websocket.Dial(t.Context(), url, nil)
	require.NoError(t, err)
	defer connection.CloseNow()
	v := visit{t, connection, false}
	v.send(`{"protocol":"xml","version":1}`)
	assert.Contains(t, string(v.receive()), `The protocol 'xml' is not supported.`)
	_, _, err = connection.Read(t.Context())
	assert.Error(t, err, "the connection is closed")

	big := connect(t, url, "json")
	big.send(`{"type":1,"target":"SubscribeToJob","arguments":["` + strings.Repeat("x", 2000) + `"]}`)
	_, _, err = big.connection.Read(t.Context())
	assert.Error(t, err, "too long a message")

	recorder := httptest.NewRecorder()
	hub.Negotiate(recorder, nil)
	var answer struct {
		ConnectionToken     string `json:"connectionToken"`
		AvailableTransports []struct{ Transport string }
	}
	require.NoError(t, json.Unmarshal(recorder.Body.Bytes(), &answer))
	assert.NotEmpty(t, answer.ConnectionToken)
	assert.Equal(t, "WebSockets", answer.AvailableTransports[0].Transport)
}

// A visitor who stops reading must be disconnected and must not hold back the others.
func TestSlowVisitor(t *testing.T) {
	hub, url := start(t)
	slow, good := connect(t, url, "json"), connect(t, url, "json")
	for _, v := range []visit{slow, good} {
		v.send(`{"type":1,"invocationId":"0","target":"SubscribeToAllJobs","arguments":[]}`)
		v.receive()
	}
	update := JobUpdate{JobName: strings.Repeat("x", 10_000)}
	for range 5000 { // 50 MB, more than the network buffers take
		hub.Publish("all_jobs", "ReceiveJobUpdate", "jobs.x", update)
		good.receive()
	}
	assert.EqualValues(t, 1, testutil.ToFloat64(hub.slow))
	require.Eventually(t, func() bool { return testutil.ToFloat64(hub.visitors) == 1 }, 5*time.Second, 10*time.Millisecond)
}

func TestClose(t *testing.T) {
	hub, url := start(t)
	v := connect(t, url, "json")
	done := make(chan struct{})
	go func() { hub.Close(); close(done) }()
	assert.JSONEq(t, `{"type":7,"allowReconnect":true}`, strings.TrimSuffix(string(v.receive()), "\x1e"))
	_, _, err := v.connection.Read(t.Context())
	assert.Error(t, err)
	<-done
	assert.Empty(t, hub.groups)
}

func TestDecodeGarbage(t *testing.T) {
	for _, frame := range []string{"", "\x00", "\x05\x91", "\x01\xc0", "\x02\x91\xa1", "\xff\xff\xff\xff\xff\xff\xff\xff\xff\x01", "\x03\x92\x01\x80", "{", "null\x1e", "[]\x1e"} {
		_, _ = binaryProtocol{}.decode([]byte(frame)) // must not panic
		_, _ = jsonProtocol{}.decode([]byte(frame))
		_, err := handshake([]byte(frame))
		assert.Error(t, err)
	}
}

// A message can claim to hold a longer list than it does. Reading it may not take memory for that.
func TestDecodeClaims(t *testing.T) {
	const claim = "\xdd\x7f\xff\xff\xff" // a list of 2,147,483,647 items
	for name, message := range map[string]string{
		"message":   claim + "\x01",
		"headers":   "\x95\x01" + claim,
		"arguments": "\x95\x01\x80\xc0\xa1m" + claim,
		"argument":  "\x95\x01\x80\xc0\xa1m\x91" + claim,
		"nested":    "\x95\x01\x80\xc0\xa1m\x91\x91\x91" + claim,
		"text":      "\x95\x01\x80\xdb\x7f\xff\xff\xff",
	} {
		var before, after runtime.MemStats
		runtime.ReadMemStats(&before)
		_, err := decodeBinary([]byte(message))
		runtime.ReadMemStats(&after)
		assert.Error(t, err, name)
		assert.Less(t, after.TotalAlloc-before.TotalAlloc, uint64(4<<20), name)
	}
}

func TestDecodeArguments(t *testing.T) {
	for name, test := range map[string]struct {
		arguments any
		text      string
		refused   bool
	}{
		"text":      {[]any{"worker"}, "worker", false},
		"long text": {[]any{strings.Repeat("a", 300)}, strings.Repeat("a", 300), false},
		"nil":       {[]any{nil}, "", false},
		"number":    {[]any{5}, "", true},
		"list":      {[]any{[]any{"worker"}}, "", true},
		"none":      {nil, "", true},
		"two":       {[]any{"a", "b"}, "", true},
	} {
		raw, err := msgpack.Marshal([]any{invocation, map[string]string{"a": "b"}, "7", "SubscribeToJob", test.arguments, []string{}})
		require.NoError(t, err, name)
		m, err := decodeBinary(raw)
		require.NoError(t, err, name)
		assert.Equal(t, "7", m.InvocationID, name)
		assert.Equal(t, "SubscribeToJob", m.Target, name)
		text, err := m.text()
		assert.Equal(t, test.refused, err != nil, name)
		assert.Equal(t, test.text, text, name)
	}
}

func TestVisitorAddress(t *testing.T) {
	for header, want := range map[string]string{
		"192.0.2.1":           "192.0.2.1",
		"::ffff:192.0.2.1":    "192.0.2.1",
		"2001:db8:1:2:3::4":   "2001:db8:1:2::/64",
		"2001:db8:1:2:ffff::": "2001:db8:1:2::/64",
		"fe80::1%eth0":        "fe80::/64",
		"":                    "",
		"unknown":             "",
	} {
		r := httptest.NewRequest(http.MethodGet, "/", nil)
		r.Header.Set("CF-Connecting-IP", header)
		r.Header.Set("X-Real-IP", "198.51.100.1") // another CDN's server, which many visitors share
		assert.Equal(t, want, visitorAddress(r), header)
	}
}

// One address can't take every place, and a place is free again when its visitor leaves.
func TestPlaces(t *testing.T) {
	hub, url := start(t)
	dial := func(address string) (*websocket.Conn, int) {
		connection, response, err := websocket.Dial(t.Context(), url, &websocket.DialOptions{HTTPHeader: http.Header{"CF-Connecting-IP": {address}}})
		if err != nil {
			return nil, response.StatusCode
		}
		t.Cleanup(func() { _ = connection.CloseNow() })
		return connection, response.StatusCode
	}
	var first *websocket.Conn
	for i := range maxPerAddress {
		connection, status := dial("192.0.2.1")
		require.Equal(t, http.StatusSwitchingProtocols, status)
		if i == 0 {
			first = connection
		}
	}
	_, status := dial("192.0.2.1")
	assert.Equal(t, http.StatusServiceUnavailable, status)
	_, status = dial("192.0.2.2")
	assert.Equal(t, http.StatusSwitchingProtocols, status, "another address has its own places")

	require.NoError(t, first.CloseNow())
	require.Eventually(t, func() bool {
		_, status := dial("192.0.2.1")
		return status == http.StatusSwitchingProtocols
	}, 5*time.Second, 20*time.Millisecond)

	hub.placesMu.Lock()
	hub.taken = maxVisitors
	hub.placesMu.Unlock()
	_, status = dial("192.0.2.3")
	assert.Equal(t, http.StatusServiceUnavailable, status, "the server is full")
}
