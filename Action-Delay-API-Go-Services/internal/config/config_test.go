package config

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type sample struct {
	Base struct {
		APIKey string `json:"API_Key"`
		ZoneID string `json:"ZoneId"`
	}
}

func TestParseAcceptsWhatDotNetAccepted(t *testing.T) {
	// The live appsettings.json files have trailing commas; some were saved with a byte order mark.
	raw := "\xef\xbb\xbf" + `{
		// a comment
		"Logging": {"LogLevel": {"Default": "Information",}},
		"base": {"api_key": "k", "ZoneId": "z",},
	}`
	var got sample
	require.NoError(t, Parse([]byte(raw), &got))
	assert.Equal(t, "k", got.Base.APIKey)
	assert.Equal(t, "z", got.Base.ZoneID)
}

func TestLoadNamesTheFileOnError(t *testing.T) {
	path := filepath.Join(t.TempDir(), "appsettings.json")
	require.NoError(t, os.WriteFile(path, []byte(`{"Base": `), 0o600))
	var got sample
	err := Load(path, &got)
	require.Error(t, err)
	assert.Contains(t, err.Error(), path)

	assert.ErrorIs(t, Load(filepath.Join(t.TempDir(), "missing.json"), &got), os.ErrNotExist)
}
