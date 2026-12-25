// Package config reads the JSON settings files the .NET services used (appsettings.json and
// Config.json), so a Go service can start from the file that is already on the host.
package config

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"

	"github.com/tailscale/hujson"
)

// Load reads the file at path into v. Comments and trailing commas are allowed, as they were in
// .NET, and so is a leading byte order mark. Keys match without regard to case and unknown keys
// are ignored, also as in .NET.
func Load(path string, v any) error {
	raw, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	if err := Parse(raw, v); err != nil {
		return fmt.Errorf("%s: %w", path, err)
	}
	return nil
}

// Parse is Load for bytes already in memory.
func Parse(raw []byte, v any) error {
	raw = bytes.TrimPrefix(raw, []byte("\xef\xbb\xbf"))
	standard, err := hujson.Standardize(raw)
	if err != nil {
		return err
	}
	return json.Unmarshal(standard, v)
}
