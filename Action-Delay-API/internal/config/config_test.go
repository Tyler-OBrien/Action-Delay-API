package config

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestLoad(t *testing.T) {
	path := filepath.Join(t.TempDir(), "appsettings.json")
	require.NoError(t, os.WriteFile(path, []byte("\xef\xbb\xbf"+`{
		// The live files have comments and trailing commas.
		"Base": {
			"PostgresConnectionString": "Server=localhost",
			"SENTRY_DSN": "dsn",
			"SendClickhouseResultsToNATS": true,
			"NATSConnectionURLsForEvents": ["nats://a", "nats://b",],
		},
		"Kestrel": {"Endpoints": {"Http": {"Url": "http://127.0.0.1:7000", "Protocols": "Http1"}}},
	}`), 0o600))
	settings, err := Load(path)
	require.NoError(t, err)
	assert.Equal(t, "Server=localhost", settings.Base.PostgresConnectionString)
	assert.Equal(t, "dsn", settings.Base.SentryDSN)
	assert.True(t, settings.Base.SendClickhouseResultsToNATS)
	assert.Equal(t, []string{"nats://a", "nats://b"}, settings.Base.NATSConnectionURLsForEvents)
	assert.Equal(t, []string{"http://127.0.0.1:5199/internal/locations"}, settings.Base.LocationRosterURLs, "the default")

	address, err := settings.Kestrel.Endpoints.HTTP.Address()
	require.NoError(t, err)
	assert.Equal(t, "127.0.0.1:7000", address)
	address, err = settings.Kestrel.Endpoints.HTTPPrometheus.Address()
	require.NoError(t, err)
	assert.Equal(t, "127.0.0.1:9017", address, "the default")

	_, err = Endpoint{URL: "127.0.0.1:80"}.Address()
	assert.Error(t, err)
}
