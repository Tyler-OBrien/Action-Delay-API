// Package config reads the API's settings file, appsettings.json. Its layout is the one the .NET
// version of this API used, so both can run from the same file.
package config

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"

	"github.com/tailscale/hujson"
)

// Settings is what the file can set.
type Settings struct {
	Base    Base
	Kestrel struct {
		Endpoints struct {
			HTTP           Endpoint `json:"Http"`
			HTTPPrometheus Endpoint `json:"HttpPrometheus"`
		}
	}
}

// Endpoint is an address to listen on, as a URL ("http://127.0.0.1:7543").
type Endpoint struct {
	URL string `json:"Url"`
}

// Base holds the settings of the API itself.
type Base struct {
	// Connection strings in .NET's "Key=Value;Key=Value" form.
	PostgresConnectionString   string
	ClickhouseConnectionString string

	// The NATS servers whose job updates go to the website's live view.
	NATSConnectionURLsForEvents []string
	// With SendClickhouseResultsToNATS, rows written through this API are also published to NATS,
	// from where the other servers copy them. NATSConnectionURLClickhouse is optional.
	NATSConnectionURL           string
	NATSConnectionURLClickhouse string
	SendClickhouseResultsToNATS bool
	// With ClickhouseOnlyThroughNATS, rows are published and nothing else: clickhouse-sync inserts
	// them on every server, this one included. So rows are taken in while ClickHouse is down.
	ClickhouseOnlyThroughNATS bool

	// The key for sending results and rows (/v2/externaljob). ArrivalsAPIKey only opens
	// /v2/externaljob/Arrivals: other companies' services hold it.
	ExternalJobAPIKey string
	ArrivalsAPIKey    string

	// Where to read the health of the locations, best first. The next one is asked when one
	// doesn't answer.
	LocationRosterURLs []string

	SentryDSN string `json:"SENTRY_DSN"`
	// The OTLP/HTTP address that traces are sent to ("http://127.0.0.1:4318"). Empty: no traces.
	TracesURL string
}

// Load reads the settings file. Comments, trailing commas and a byte order mark are allowed and
// keys match in any case, as in .NET.
func Load(path string) (Settings, error) {
	var settings Settings
	settings.Kestrel.Endpoints.HTTP.URL = "http://127.0.0.1:7543"
	settings.Kestrel.Endpoints.HTTPPrometheus.URL = "http://127.0.0.1:9017"
	settings.Base.LocationRosterURLs = []string{"http://127.0.0.1:5199/internal/locations"}

	raw, err := os.ReadFile(path)
	if err != nil {
		return settings, err
	}
	raw, err = hujson.Standardize(bytes.TrimPrefix(raw, []byte("\xef\xbb\xbf")))
	if err != nil {
		return settings, fmt.Errorf("%s: %w", path, err)
	}
	if err := json.Unmarshal(raw, &settings); err != nil {
		return settings, fmt.Errorf("%s: %w", path, err)
	}
	return settings, nil
}

// Address is the endpoint in the form net.Listen takes.
func (e Endpoint) Address() (string, error) {
	parsed, err := url.Parse(e.URL)
	if err != nil {
		return "", err
	}
	if parsed.Scheme != "http" || parsed.Port() == "" {
		return "", errors.New("listen address must look like http://127.0.0.1:7543")
	}
	return parsed.Host, nil
}
