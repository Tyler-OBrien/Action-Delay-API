package main

import (
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"

	"action-delay-services/internal/config"
	"action-delay-services/internal/lookingglass"
)

// The example is what gets copied to the host.
func TestExampleSettings(t *testing.T) {
	var cfg settings
	require.NoError(t, config.Load("../../deploy/looking-glass.example.json", &cfg))
	assert.True(t, cfg.Enabled)
	assert.Empty(t, cfg.BlockedDomains, "our own sites may be checked")
	_, err := lookingglass.New(lookingglass.Options{BlockedDomains: cfg.BlockedDomains, BlockedTargets: cfg.BlockedTargets, PublicURL: cfg.PublicURL, Contact: cfg.Contact})
	assert.NoError(t, err)
}
