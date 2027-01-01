package config

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func load(t *testing.T, change func(string) string) (*Config, error) {
	t.Helper()
	b, err := os.ReadFile("../../config.yaml")
	if err != nil {
		t.Fatal(err)
	}
	p := filepath.Join(t.TempDir(), "config.yaml")
	if err := os.WriteFile(p, []byte(change(string(b))), 0o600); err != nil {
		t.Fatal(err)
	}
	return Load(p)
}

func TestMisspelledSettingStopsTheStart(t *testing.T) {
	_, err := load(t, func(s string) string { return strings.Replace(s, "maxSpanDays:", "maxSpanDay:", 1) })
	if err == nil || !strings.Contains(err.Error(), "maxSpanDay") {
		t.Fatalf("got %v, want an error that names the setting", err)
	}
}

// Everything but one path forwards SQL, so a missing address must not open the port to the network.
func TestListensOnThisServerOnly(t *testing.T) {
	c, err := load(t, func(s string) string { return strings.Replace(s, "listen: ", "# listen: ", 1) })
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(c.Listen, "127.0.0.1:") {
		t.Fatalf("listens on %q", c.Listen)
	}
}

// The value ends up in every question about the prepared tables.
func TestQuantileFunctionIsOneOfTwo(t *testing.T) {
	for value, good := range map[string]bool{"quantilesBFloat16": true, "quantiles": true, "quantilesTDigest": false, "x)--": false} {
		c, err := Load("../../config.yaml")
		if err != nil {
			t.Fatal(err)
		}
		c.Families[0].QuantileFunction = value
		if err := c.validate(); (err == nil) != good {
			t.Errorf("%q: %v", value, err)
		}
	}
}

// A tier either has a whole prepared table, or none: then the raw rows are counted.
func TestTierIsWholeOrEmpty(t *testing.T) {
	whole := "m30: { table: api_errors_mv, timeCol: average_time, granularityMin: 30 }"
	for tier, good := range map[string]bool{"m30: {}": true, whole: true, "m30: { table: api_errors_mv }": false, "m30: { timeCol: average_time }": false} {
		_, err := load(t, func(s string) string { return strings.Replace(s, "\n      m30: {}", "\n      "+tier, 1) })
		if (err == nil) != good {
			t.Errorf("%s: got %v", tier, err)
		}
	}
}
