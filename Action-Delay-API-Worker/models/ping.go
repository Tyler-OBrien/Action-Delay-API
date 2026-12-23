package models

type PingRequest struct {
	Hostname                string   `json:"Hostname"`
	TimeoutMs               *int     `json:"TimeoutMs,omitempty"`
	PingCount               *int     `json:"PingCount,omitempty"`
	NetType                 *NetType `json:"NetType,omitempty"`
	CustomDNSServerOverride string   `json:"CustomDNSServerOverride,omitempty"`
	Public                  bool     `json:"Public,omitempty"` // see HTTPRequest.Public
	BlockedTargets          []string `json:"BlockedTargets,omitempty"`
}

type PingResponse struct {
	WasSuccess        bool    `json:"WasSuccess"`
	ProxyFailure      bool    `json:"ProxyFailure,omitempty"`
	FailureKind       string  `json:"FailureKind,omitempty"`
	Info              string  `json:"Info,omitempty"`
	ResponseTimeMsAvg float64 `json:"ResponseTimeMsAvg,omitempty"`

	// Set only on replies to Public probes.
	Public            bool    `json:"Public,omitempty"`
	RemoteIP          string  `json:"RemoteIP,omitempty"`
	Sent              int     `json:"Sent,omitempty"`
	Received          int     `json:"Received,omitempty"`
	ResponseTimeMsMin float64 `json:"ResponseTimeMsMin,omitempty"`
	ResponseTimeMsMax float64 `json:"ResponseTimeMsMax,omitempty"`
}

func FailedPingResponse(info string) *PingResponse {
	return &PingResponse{
		ProxyFailure: true,
		FailureKind:  FailureInternal,
		Info:         info,
	}
}
