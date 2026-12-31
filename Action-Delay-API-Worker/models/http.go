package models

import "time"

type HTTPRequest struct {
	URL                                  string            `json:"URL,omitempty"`
	Headers                              map[string]string `json:"Headers,omitempty"`
	TimeoutMs                            *int              `json:"TimeoutMs,omitempty"`
	RetriesCount                         *int              `json:"RetriesCount,omitempty"`
	NetType                              *NetType          `json:"NetType,omitempty"`
	HttpType                             *int              `json:"HttpType,omitempty"`
	EnableConnectionReuse                *bool             `json:"EnableConnectionReuse,omitempty"`
	Method                               *MethodType       `json:"Method,omitempty"`
	Base64Body                           string            `json:"Base64Body,omitempty"`
	Body                                 []byte            `json:"Body,omitempty"`
	RandomBytesBody                      *int              `json:"RandomBytesBody,omitempty"`
	RandomSeed                           *int              `json:"RandomSeed,omitempty"`
	ContentType                          string            `json:"ContentType,omitempty"`
	ReturnBody                           *bool             `json:"ReturnBody,omitempty"`
	ReturnBodySha256                     *bool             `json:"ReturnBodySha256,omitempty"`
	ReturnBodyOnError                    *bool             `json:"ReturnBodyOnError,omitempty"`
	DNSResolveOverride                   string            `json:"DNSResolveOverride,omitempty"`
	CustomDNSServerOverride              string            `json:"CustomDNSServerOverride,omitempty"`
	NoResponseHeaders                    *bool             `json:"NoResponseHeaders,omitempty"`
	ResponseHeaders                      []string          `json:"ResponseHeaders,omitempty"`
	AlwaysAllResponseHeadersOnNonSuccess *bool             `json:"AlwaysAllResponseHeadersOnNonSuccessStatusCode,omitempty"`
	DisableAutoDecompression             *bool             `json:"DisableAutomaticResponseDecompression,omitempty"`
	// Public marks a probe a stranger asked for: the worker applies the fixed rules in
	// services/public.go. BlockedTargets are CIDRs such a probe may not connect to.
	Public         bool     `json:"Public,omitempty"`
	BlockedTargets []string `json:"BlockedTargets,omitempty"`
}

type HTTPResponse struct {
	WasSuccess   bool   `json:"WasSuccess"`
	StatusCode   int    `json:"StatusCode"`
	ProxyFailure bool   `json:"ProxyFailure,omitempty"`
	FailureKind  string `json:"FailureKind,omitempty"`
	// Always written, like .NET ({} and ""): Core dereferences both without null checks.
	Headers                    map[string]string `json:"Headers"`
	Body                       string            `json:"Body"`
	Info                       string            `json:"Info,omitempty"`
	BodySha256                 string            `json:"BodySha256,omitempty"`
	GeneratedRandomBytesSha256 string            `json:"GeneratedRandomBytesSha256,omitempty"`
	ResponseUTC                *time.Time        `json:"ResponseUTC,omitempty"`
	ResponseTimeMs             *float64          `json:"ResponseTimeMs,omitempty"`

	// Set only on replies to Public probes.
	Public    bool         `json:"Public,omitempty"`
	RemoteIP  string       `json:"RemoteIP,omitempty"`
	Protocol  string       `json:"Protocol,omitempty"`
	Timings   *HTTPTimings `json:"Timings,omitempty"`
	BytesRead int64        `json:"BytesRead,omitempty"`
	BodyCut   string       `json:"BodyCut,omitempty"` // "size", "time" or "error" when reading stopped before the end
}

// HTTPTimings are the phases of one request in milliseconds; 0 when a phase did not happen.
type HTTPTimings struct {
	DnsMs     float64 `json:"DnsMs"`
	ConnectMs float64 `json:"ConnectMs"`
	TlsMs     float64 `json:"TlsMs"`
	TtfbMs    float64 `json:"TtfbMs"`
	BodyMs    float64 `json:"BodyMs"`
}

func NewHTTPResponse() *HTTPResponse {
	now := time.Now().UTC()
	return &HTTPResponse{
		Headers:     make(map[string]string),
		ResponseUTC: &now,
	}
}

func FailedHTTPResponse(info string) *HTTPResponse {
	resp := NewHTTPResponse()
	resp.WasSuccess = false
	resp.StatusCode = 502
	resp.ProxyFailure = true
	resp.FailureKind = FailureInternal
	resp.Info = info
	return resp
}

// TimeoutHTTPResponse is a measurement of the target, not a proxy failure: the target did not
// answer within TimeoutMs.
func TimeoutHTTPResponse(info string) *HTTPResponse {
	resp := NewHTTPResponse()
	resp.WasSuccess = false
	resp.StatusCode = 504
	resp.FailureKind = FailureTimeout
	resp.Info = info
	return resp
}
