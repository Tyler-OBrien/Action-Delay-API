package config

import (
	"strings"
	"testing"
)

func TestParseAppSettingsJSON(t *testing.T) {
	input := `{
  "Logging": {
    "LogLevel": {
      "Default": "Information",
      "Microsoft.Hosting.Lifetime": "Information"
    }
  },
  "Base": {
    "SENTRY_DSN": "https://xxxx",
    "NATSConnectionURLs": ["nats://127.0.0.1:4222", "nats://action-delay-api-nl:4222"],
    "location": "PDX",
    "HttpRequestSecret": "test-secret",
    "DumpToDirectoryForDictionaryTraining": false,
  },
  "Kestrel": {
    "Endpoints": {
      "Http": {
        "Url": "http://192.0.2.10:7843",
        "Protocols": "Http1AndHttp2",
      },
       "Https": {
        "Url": "https://192.0.2.10:7844",
        "Protocols": "Http1AndHttp2",
        "Certificate": { "Path": "/opt/certs/test.pfx", "Password": "pw" },
      },
      "HttpPrometheus": {
        "Url": "http://192.0.2.10:9217",
        "Protocols": "Http1AndHttp2",
      },
    }
  }
}`

	cfg, err := Parse([]byte(input), ".json")
	if err != nil {
		t.Fatalf("Parse failed: %v", err)
	}

	// Check Base section parsed correctly
	if cfg.SentryDSN != "https://xxxx" {
		t.Errorf("SentryDSN = %q, want %q", cfg.SentryDSN, "https://xxxx")
	}
	if cfg.Location != "PDX" {
		t.Errorf("Location = %q, want %q", cfg.Location, "PDX")
	}
	if cfg.HttpRequestSecret != "test-secret" {
		t.Errorf("HttpRequestSecret = %q, want %q", cfg.HttpRequestSecret, "test-secret")
	}
	if len(cfg.NATSConnectionURLs) != 2 {
		t.Errorf("NATSConnectionURLs len = %d, want 2", len(cfg.NATSConnectionURLs))
	}
	if cfg.NATSConnectionURLs[0] != "nats://127.0.0.1:4222" {
		t.Errorf("NATSConnectionURLs[0] = %q, want %q", cfg.NATSConnectionURLs[0], "nats://127.0.0.1:4222")
	}

	// Check Kestrel endpoints parsed correctly
	if len(cfg.Endpoints) != 3 {
		t.Errorf("Endpoints len = %d, want 3", len(cfg.Endpoints))
	}
	if !cfg.HasHTTPEndpoints() {
		t.Error("HasHTTPEndpoints() = false, want true")
	}

	// Every endpoint is kept, in name order, with its scheme and address
	want := []struct {
		name, addr string
		https      bool
	}{{"Http", "192.0.2.10:7843", false}, {"HttpPrometheus", "192.0.2.10:9217", false}, {"Https", "192.0.2.10:7844", true}}
	for i, w := range want {
		ep := cfg.Endpoints[i]
		addr, https, err := ep.ListenAddr()
		if ep.Name != w.name || addr != w.addr || https != w.https || err != nil {
			t.Errorf("Endpoints[%d] = %s %s https=%v err=%v, want %s %s https=%v", i, ep.Name, addr, https, err, w.name, w.addr, w.https)
		}
	}
	if https := cfg.Endpoints[2]; https.CertPath != "/opt/certs/test.pfx" || https.CertPassword != "pw" {
		t.Errorf("Https certificate = %q / %q", https.CertPath, https.CertPassword)
	}
}

func TestParseNoKestrelEndpoints(t *testing.T) {
	input := `{
  "Base": {
    "location": "NYC",
    "NATSConnectionURLs": ["nats://localhost:4222"]
  }
}`

	cfg, err := Parse([]byte(input), ".json")
	if err != nil {
		t.Fatalf("Parse failed: %v", err)
	}

	if cfg.Location != "NYC" {
		t.Errorf("Location = %q, want %q", cfg.Location, "NYC")
	}
	if cfg.HasHTTPEndpoints() {
		t.Error("HasHTTPEndpoints() = true, want false")
	}
}

func TestParseEmptyConfig(t *testing.T) {
	input := `{}`

	cfg, err := Parse([]byte(input), ".json")
	if err != nil {
		t.Fatalf("Parse failed: %v", err)
	}

	if cfg == nil {
		t.Fatal("cfg is nil")
	}
	if cfg.HasHTTPEndpoints() {
		t.Error("HasHTTPEndpoints() = true, want false for empty config")
	}
}

// YAML configs are not supported; they must fail with a clear error, not as malformed JSON.
func TestParse_RejectsYAML(t *testing.T) {
	for _, ext := range []string{".yaml", ".YML"} {
		if _, err := Parse([]byte("location: NY\n"), ext); err == nil || !strings.Contains(err.Error(), "appsettings.json") {
			t.Errorf("Parse(%s) error = %v, want a clear unsupported-format error", ext, err)
		}
	}
}

func TestParseTrailingCommas(t *testing.T) {
	// JSON with trailing commas should parse correctly
	input := `{
  "Base": {
    "location": "LAX",
    "NATSConnectionURLs": ["nats://localhost:4222",],
  },
}`

	cfg, err := Parse([]byte(input), ".json")
	if err != nil {
		t.Fatalf("Parse with trailing commas failed: %v", err)
	}

	if cfg.Location != "LAX" {
		t.Errorf("Location = %q, want %q", cfg.Location, "LAX")
	}
}

func TestGetHTTPEndpoint(t *testing.T) {
	input := `{
  "Kestrel": {
    "Endpoints": {
      "Https": {
        "Url": "https://example.com:443"
      },
      "Http": {
        "Url": "http://example.com:80"
      }
    }
  }
}`

	cfg, err := Parse([]byte(input), ".json")
	if err != nil {
		t.Fatalf("Parse failed: %v", err)
	}

	httpURL := cfg.GetHTTPEndpoint()
	if httpURL != "http://example.com:80" {
		t.Errorf("GetHTTPEndpoint() = %q, want %q", httpURL, "http://example.com:80")
	}
}

func TestParse_LegacySingleNATSConnectionURL(t *testing.T) {
	cfg, err := Parse([]byte(`{"Base":{"location":"AMS","NATSConnectionURL":"nats://127.0.0.1:4222"}}`), ".json")
	if err != nil {
		t.Fatalf("Parse: %v", err)
	}
	if len(cfg.NATSConnectionURLs) != 1 || cfg.NATSConnectionURLs[0] != "nats://127.0.0.1:4222" {
		t.Fatalf("NATSConnectionURLs = %v, want the legacy URL", cfg.NATSConnectionURLs)
	}
}

func TestParse_KeysCaseInsensitiveLikeDotNet(t *testing.T) {
	cfg, err := Parse([]byte(`{"Base":{"Location":"AMS","natsconnectionurls":["nats://a:4222"]}}`), ".json")
	if err != nil {
		t.Fatalf("Parse: %v", err)
	}
	if cfg.Location != "AMS" || len(cfg.NATSConnectionURLs) != 1 {
		t.Fatalf("got location=%q urls=%v", cfg.Location, cfg.NATSConnectionURLs)
	}
}
