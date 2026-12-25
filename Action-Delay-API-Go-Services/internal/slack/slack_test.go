package slack

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestPost(t *testing.T) {
	var got string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		got = r.Method + " " + r.Header.Get("Content-Type") + " " + string(body)
		_, _ = io.WriteString(w, "ok")
	}))
	defer server.Close()
	require.NoError(t, New(server.URL+"/services/T0/B0/secret").Post(context.Background(), "line one\nline <two>"))
	assert.Equal(t, `POST application/json; charset=utf-8 {"text":"line one\nline \u003ctwo\u003e"}`, got)
}

func TestPostErrorsNeverShowTheURL(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNotFound)
		_, _ = io.WriteString(w, "no_service\n")
	}))
	err := New(server.URL+"/services/T0/B0/secret").Post(context.Background(), "x")
	assert.EqualError(t, err, "slack webhook: HTTP 404: no_service")

	server.Close() // now nothing is listening
	err = New(server.URL+"/services/T0/B0/secret").Post(context.Background(), "x")
	require.Error(t, err)
	assert.NotContains(t, err.Error(), "secret")
	assert.NotContains(t, err.Error(), "services")

	err = New("://bad secret").Post(context.Background(), "x")
	require.Error(t, err)
	assert.NotContains(t, err.Error(), "secret")
}
