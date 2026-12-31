package edge

import (
	"bytes"
	"log/slog"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"action-delay-api-healthchecks/v2/internal/config"
)

func TestWithoutLogin(t *testing.T) {
	for in, want := range map[string]string{
		"nats://127.0.0.1:4222":                  "nats://127.0.0.1:4222",
		"nats://user:secret@a.example:4222":      "a.example:4222",
		"nats://secret@a.example:4222":           "a.example:4222",
		"user:secret@a.example":                  "a.example",
		"nats://u:sec@ret@a:4222, nats://u:s@b":  "a:4222,b",
		"nats://a.example:4222,nats://b.example": "nats://a.example:4222,nats://b.example",
	} {
		assert.Equal(t, want, withoutLogin(in), in)
	}
}

func TestNewClient_KeepsTheLoginToItself(t *testing.T) {
	var logged bytes.Buffer
	log := slog.New(slog.NewTextHandler(&logged, nil))
	// Nothing listens there: the client starts anyway and keeps trying
	client, err := NewClient(config.NATSConfig{URL: "nats://user:secret@127.0.0.1:1"}, log)
	require.NoError(t, err)
	client.Close()
	assert.Contains(t, logged.String(), "127.0.0.1:1")
	assert.NotContains(t, logged.String(), "secret")

	_, err = NewClient(config.NATSConfig{URL: "nats://user:secret@127.0.0.1:port"}, log)
	require.Error(t, err)
	assert.NotContains(t, err.Error(), "secret")
}
