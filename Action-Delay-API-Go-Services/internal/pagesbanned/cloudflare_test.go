package pagesbanned

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func testClient(t *testing.T, handler http.HandlerFunc) *Cloudflare {
	t.Helper()
	server := httptest.NewServer(handler)
	t.Cleanup(server.Close)
	client := NewCloudflare("zone123", "token456")
	client.BaseURL = server.URL
	client.RetryDelay = time.Millisecond
	return client
}

func TestCloudflareCalls(t *testing.T) {
	var seen []string
	client := testClient(t, func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		seen = append(seen, r.Method+" "+r.URL.Path+" "+string(body))
		assert.Equal(t, "Bearer token456", r.Header.Get("Authorization"))
		_, _ = io.WriteString(w, `{"success":true,"errors":[],"messages":[],"result":{"id":"abc","hostname":"www.example.com","verification_errors":["x"]}}`)
	})
	created, err := client.Create(context.Background(), "www.example.com")
	require.NoError(t, err)
	assert.Equal(t, "abc", created.ID)
	got, err := client.Get(context.Background(), "abc")
	require.NoError(t, err)
	assert.Equal(t, []string{"x"}, got.VerificationErrors)
	require.NoError(t, client.Delete(context.Background(), "abc"))
	assert.Equal(t, []string{
		// No certificate is requested: "ssl" is sent as null, as the .NET service sent it.
		`POST /zones/zone123/custom_hostnames {"hostname":"www.example.com","ssl":null}`,
		`GET /zones/zone123/custom_hostnames/abc `,
		`DELETE /zones/zone123/custom_hostnames/abc `,
	}, seen)
}

func TestCloudflareErrors(t *testing.T) {
	for name, tc := range map[string]struct {
		status int
		body   string
		want   string
	}{
		"api errors":  {400, `{"success":false,"errors":[{"code":1414,"message":"banned"},{"code":7,"message":"other"}]}`, "Error with Creating Custom Hostname for h.example.com: 1414 - banned | 7 - other"},
		"not success": {200, `{"success":false,"errors":[]}`, "Response Success did not indicate success"},
		"empty":       {403, ``, "Could not get response Creating Custom Hostname for h.example.com from API, API returned nothing, Status Code: 403"},
		"not json":    {403, `<html>blocked</html>`, "Could not read response Creating Custom Hostname for h.example.com from API, Status Code: 403"},
		"no result":   {200, `{"success":true}`, "Could not get response Creating Custom Hostname for h.example.com from API, no result"},
	} {
		t.Run(name, func(t *testing.T) {
			client := testClient(t, func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(tc.status)
				_, _ = io.WriteString(w, tc.body)
			})
			_, err := client.Create(context.Background(), "h.example.com")
			assert.EqualError(t, err, tc.want)
		})
	}
}

func TestCloudflareRetriesTransientFailures(t *testing.T) {
	var calls atomic.Int32
	client := testClient(t, func(w http.ResponseWriter, _ *http.Request) {
		if calls.Add(1) <= 3 {
			w.WriteHeader(http.StatusBadGateway)
			return
		}
		_, _ = io.WriteString(w, `{"success":true,"result":{"id":"abc"}}`)
	})
	_, err := client.Get(context.Background(), "abc")
	require.NoError(t, err)
	assert.EqualValues(t, 4, calls.Load())

	// It gives up after the first try and six more, and reports the last answer.
	calls.Store(-100)
	_, err = client.Get(context.Background(), "abc")
	assert.ErrorContains(t, err, "API returned nothing, Status Code: 502")
	assert.EqualValues(t, -93, calls.Load())
}

func TestCloudflareDoesNotRetryRefusals(t *testing.T) {
	var calls atomic.Int32
	client := testClient(t, func(w http.ResponseWriter, _ *http.Request) {
		calls.Add(1)
		w.WriteHeader(http.StatusTooManyRequests)
		_, _ = io.WriteString(w, `{"success":false,"errors":[{"code":971,"message":"rate limited"}]}`)
	})
	_, err := client.Get(context.Background(), "abc")
	assert.ErrorContains(t, err, "971 - rate limited")
	assert.EqualValues(t, 1, calls.Load())
}

func TestCloudflareNetworkErrorHidesTheZone(t *testing.T) {
	client := NewCloudflare("zone123", "token456")
	client.BaseURL = "http://127.0.0.1:1"
	client.Retries = 1
	client.RetryDelay = time.Millisecond
	_, err := client.Create(context.Background(), "h.example.com")
	require.Error(t, err)
	assert.NotContains(t, err.Error(), "zone123")
	assert.NotContains(t, err.Error(), "token456")
}
