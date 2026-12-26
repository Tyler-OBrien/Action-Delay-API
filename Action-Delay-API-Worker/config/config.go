package config

import (
	"fmt"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"encoding/json"
)

// Config is the main application configuration
type Config struct {
	SentryDSN                            string            `json:"SENTRY_DSN,omitempty"`
	NATSConnectionURLs                   []string          `json:"NATSConnectionURLs,omitempty"`
	NATSConnectionURL                    string            `json:"NATSConnectionURL,omitempty"`   // pre-NATSConnectionURLs configs
	NATSCredentialsFile                  string            `json:"NATSCredentialsFile,omitempty"` // .creds file (JWT + nkey seed); none when empty
	MetricsListenAddr                    string            `json:"MetricsListenAddr,omitempty"`   // e.g. "100.x.y.z:9466"; /metrics is off when empty
	Location                             string            `json:"location,omitempty"`
	NodeName                             string            `json:"NodeName,omitempty"`
	HttpRequestSecret                    string            `json:"HttpRequestSecret,omitempty"`
	EnableLogsForAllRequests             bool              `json:"EnableLogsForAllRequests,omitempty"`
	DisableLogsForErrors                 bool              `json:"DisableLogsForErrors,omitempty"`
	DumpToDirectoryForDictionaryTraining bool              `json:"DumpToDirectoryForDictionaryTraining,omitempty" yaml:"dump_to_directory_for_dictionary_training"`
	CustomRequestHeadersForAPI           map[string]string `json:"CustomRequestHeadersForAPI,omitempty"`
	// AllowedPrivateTargets are non-public CIDRs probes may reach (e.g. a test network); every other
	// loopback, private, link-local or CGNAT address is refused.
	AllowedPrivateTargets []string `json:"AllowedPrivateTargets,omitempty"`
	// DNSResolvers are the IP addresses that look up probe targets, in order, instead of the built-in ones.
	DNSResolvers []string `json:"DNSResolvers,omitempty"`

	// Kestrel-style HTTP endpoints
	Endpoints []Endpoint `json:"-"` // Populated from Kestrel section
}

// Endpoint represents an HTTP listener endpoint
type Endpoint struct {
	Name         string
	URL          string
	Protocol     string
	CertPath     string // https only: PKCS#12 (.pfx) file, as in Kestrel's Certificate.Path
	CertPassword string
}

// ListenAddr returns the endpoint's host:port and whether it is https.
func (e Endpoint) ListenAddr() (addr string, https bool, err error) {
	u, err := url.Parse(e.URL)
	if err != nil {
		return "", false, fmt.Errorf("endpoint %s: %w", e.Name, err)
	}
	switch strings.ToLower(u.Scheme) {
	case "http":
	case "https":
		https = true
	default:
		return "", false, fmt.Errorf("endpoint %s: unsupported scheme %q", e.Name, u.Scheme)
	}
	host := u.Hostname()
	if host == "*" || host == "+" { // Kestrel wildcards
		host = ""
	}
	return net.JoinHostPort(host, u.Port()), https, nil
}

// AppSettingsJSON represents the full appsettings.json structure
type AppSettingsJSON struct {
	Base    *Config        `json:"Base,omitempty"`
	Kestrel *KestrelConfig `json:"Kestrel,omitempty"`
}

// KestrelConfig represents Kestrel configuration
type KestrelConfig struct {
	Endpoints map[string]KestrelEndpoint `json:"Endpoints,omitempty"`
}

// KestrelEndpoint represents a single Kestrel endpoint
type KestrelEndpoint struct {
	URL         string              `json:"Url,omitempty"`
	Protocols   string              `json:"Protocols,omitempty"`
	Certificate *KestrelCertificate `json:"Certificate,omitempty"`
}

// KestrelCertificate is the certificate of an https endpoint (a .pfx file).
type KestrelCertificate struct {
	Path     string `json:"Path,omitempty"`
	Password string `json:"Password,omitempty"`
}

// Load reads configuration from a JSON file (appsettings.json format)
func Load(path string) (*Config, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	return Parse(data, filepath.Ext(path))
}

// removeTrailingCommas removes trailing commas from JSON (non-standard but common)
func removeTrailingCommas(data []byte) []byte {
	// Remove trailing commas before } or ]
	re := regexp.MustCompile(`,\s*([\]}])`)
	return re.ReplaceAll(data, []byte("$1"))
}

// Parse parses appsettings.json-format configuration. ext is the file's extension; YAML is refused
// with a clear error rather than failing as malformed JSON.
func Parse(data []byte, ext string) (*Config, error) {
	ext = strings.ToLower(ext)
	if ext == ".yaml" || ext == ".yml" {
		return nil, fmt.Errorf("config must be appsettings.json format (JSON), not %s", ext)
	}

	// Pre-process to remove trailing commas (common in .NET configs)
	data = removeTrailingCommas(data)

	// Parse as appsettings.json format
	var appSettings AppSettingsJSON
	// encoding/json matches names case-insensitively and keeps the last of duplicate keys, like
	// .NET configuration binding.
	if err := json.Unmarshal(data, &appSettings); err != nil {
		return nil, err
	}

	var cfg *Config
	if appSettings.Base != nil {
		cfg = appSettings.Base
	} else {
		cfg = &Config{}
	}

	// Configs older than NATSConnectionURLs set a single NATSConnectionURL (same fallback as the C# worker).
	if len(cfg.NATSConnectionURLs) == 0 && cfg.NATSConnectionURL != "" {
		cfg.NATSConnectionURLs = []string{cfg.NATSConnectionURL}
	}

	// Extract endpoints from Kestrel config
	if appSettings.Kestrel != nil && appSettings.Kestrel.Endpoints != nil {
		for name, ep := range appSettings.Kestrel.Endpoints {
			if ep.URL != "" {
				e := Endpoint{Name: name, URL: ep.URL, Protocol: ep.Protocols}
				if ep.Certificate != nil {
					e.CertPath, e.CertPassword = ep.Certificate.Path, ep.Certificate.Password
				}
				cfg.Endpoints = append(cfg.Endpoints, e)
			}
		}
		sort.Slice(cfg.Endpoints, func(i, j int) bool { return cfg.Endpoints[i].Name < cfg.Endpoints[j].Name })
	}

	return cfg, nil
}

// HasHTTPEndpoints returns true if any HTTP endpoints are configured
func (c *Config) HasHTTPEndpoints() bool {
	return len(c.Endpoints) > 0
}

// GetHTTPEndpoint returns the first HTTP endpoint URL, or empty if none
func (c *Config) GetHTTPEndpoint() string {
	for _, ep := range c.Endpoints {
		if strings.HasPrefix(ep.URL, "http://") {
			return ep.URL
		}
	}
	return ""
}

// Validate checks that required configuration fields are set
func (c *Config) Validate() error {
	var errs []string

	if c.Location == "" {
		errs = append(errs, "location is required")
	}

	if len(c.NATSConnectionURLs) == 0 && !c.HasHTTPEndpoints() {
		errs = append(errs, "either NATSConnectionURLs or Kestrel endpoints must be configured")
	}

	for i, url := range c.NATSConnectionURLs {
		if url == "" {
			errs = append(errs, fmt.Sprintf("NATSConnectionURLs[%d] is empty", i))
		}
	}

	if len(errs) > 0 {
		return fmt.Errorf("config validation failed: %s", strings.Join(errs, "; "))
	}

	return nil
}
