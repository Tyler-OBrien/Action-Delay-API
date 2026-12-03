package edge

import "action-delay-api-healthchecks/v2/internal/config"

// MethodType mirrors the C# enum; it crosses the wire as an integer.
type MethodType int

const (
	MethodGET MethodType = iota
	MethodPOST
	MethodPUT
	MethodPATCH
	MethodDELETE
	MethodOPTIONS
	MethodHEAD
)

// HTTPRequest is the request an edge worker executes on our behalf.
//
// Keys are PascalCase because the C# NATSHttpRequest carries no [JsonPropertyName] and
// System.Text.Json therefore emits property names verbatim. Matching that casing is also
// what the zstd dictionary was trained on.
//
// Optional fields are pointers so omitempty can distinguish "unset" from "false"/"zero";
// the workers treat an absent field as their own default, which is not always the zero value.
type HTTPRequest struct {
	URL                   string            `json:"URL"`
	Headers               map[string]string `json:"Headers,omitempty"`
	TimeoutMs             *int              `json:"TimeoutMs,omitempty"`
	RetriesCount          *int              `json:"RetriesCount,omitempty"`
	NetType               *config.NetType   `json:"NetType,omitempty"`
	EnableConnectionReuse *bool             `json:"EnableConnectionReuse,omitempty"`
	Method                *MethodType       `json:"Method,omitempty"`
	ReturnBody            *bool             `json:"ReturnBody,omitempty"`
	ReturnBodyOnError     *bool             `json:"ReturnBodyOnError,omitempty"`
	DNSResolveOverride    *string           `json:"DNSResolveOverride,omitempty"`
}

// HTTPResponse is the worker's reply.
//
// The C# workers declare camelCase names while the Go worker emits PascalCase; both are
// accepted because encoding/json matches field names case-insensitively. Decoding this with
// a strict, case-sensitive JSON implementation would silently zero every field - which reads
// as "every probe failed" and would disable the entire fleet.
type HTTPResponse struct {
	WasSuccess     bool     `json:"wasSuccess"`
	ProxyFailure   bool     `json:"proxyFailure"`
	StatusCode     int      `json:"statusCode"`
	Info           string   `json:"info"`
	ResponseTimeMs *float64 `json:"responseTimeMs"`
}

// ApplyLocationDefaults copies the location's transport settings onto the request. The
// caller must set NetType afterwards when it needs a specific family - this hands back
// Either whenever the location has no hard override.
func (r *HTTPRequest) ApplyLocationDefaults(location config.Location) {
	netType := config.NetEither
	if location.NetType != nil {
		netType = *location.NetType
	}
	r.NetType = &netType

	if location.DNSResolveOverride != nil && *location.DNSResolveOverride != "" {
		r.DNSResolveOverride = location.DNSResolveOverride
	}
}

// omitDefaults drops fields whose value already matches the worker's own default. This is
// what the C# client does before sending: it shrinks the payload and keeps it close to what
// the compression dictionary was trained on.
func (r *HTTPRequest) omitDefaults() {
	if r.Method != nil && *r.Method == MethodGET {
		r.Method = nil
	}
	if r.NetType != nil && *r.NetType == config.NetEither {
		r.NetType = nil
	}
	if r.EnableConnectionReuse != nil && !*r.EnableConnectionReuse {
		r.EnableConnectionReuse = nil
	}
	if r.ReturnBody != nil && *r.ReturnBody {
		r.ReturnBody = nil
	}
	if r.ReturnBodyOnError != nil && *r.ReturnBodyOnError {
		r.ReturnBodyOnError = nil
	}
}
