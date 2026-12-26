package roster

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func serve(t *testing.T, status int, body string) string {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(status)
		_, _ = w.Write([]byte(body))
	}))
	t.Cleanup(server.Close)
	return server.URL
}

func TestRefresh(t *testing.T) {
	const good = `{"status":"Ok","producer":"PDX","locations":[
		{"name":"AMS","disabled":false,"diagnostics":{"health":"ok","sinceUtc":"2026-12-26T10:00:00Z","ipv4":{"up":true},"ipv6":{"up":false}}},
		{"name":"FRA","disabled":true,"diagnostics":{"health":"offline"}},
		{"name":"SIN"}]}`
	down, warming := serve(t, 503, ""), serve(t, 200, `{"status":"Warming","locations":[]}`)

	r := New([]string{down, warming, serve(t, 200, good)})
	assert.Nil(t, r.Get("AMS"), "nothing is known before the first reading")
	require.NoError(t, r.Refresh(t.Context()))

	ams := r.Get("ams")
	require.NotNil(t, ams)
	assert.Equal(t, "ok", ams.Health)
	assert.Equal(t, "PDX", ams.Producer)
	assert.True(t, *ams.IPv4Up)
	assert.False(t, *ams.IPv6Up)
	assert.True(t, r.Get("FRA").Disabled)
	assert.Nil(t, r.Get("FRA").IPv4Up)
	assert.Nil(t, r.Get("SIN"), "no verdict")

	// When every source fails the last reading stays, for five minutes.
	r.urls = []string{down, warming}
	require.ErrorContains(t, r.Refresh(t.Context()), "status is Warming")
	assert.NotNil(t, r.Get("AMS"))
	r.current.Load().at = time.Now().Add(-6 * time.Minute)
	assert.Nil(t, r.Get("AMS"))
}
