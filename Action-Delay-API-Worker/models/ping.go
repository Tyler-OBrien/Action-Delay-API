package models

type PingRequest struct {
	Hostname                string   `json:"Hostname"`
	TimeoutMs               *int     `json:"TimeoutMs,omitempty"`
	PingCount               *int     `json:"PingCount,omitempty"`
	NetType                 *NetType `json:"NetType,omitempty"`
	CustomDNSServerOverride string   `json:"CustomDNSServerOverride,omitempty"`
}

type PingResponse struct {
	WasSuccess        bool    `json:"WasSuccess"`
	ProxyFailure      bool    `json:"ProxyFailure,omitempty"`
	FailureKind       string  `json:"FailureKind,omitempty"`
	Info              string  `json:"Info,omitempty"`
	ResponseTimeMsAvg float64 `json:"ResponseTimeMsAvg,omitempty"`
}

func FailedPingResponse(info string) *PingResponse {
	return &PingResponse{
		ProxyFailure: true,
		FailureKind:  FailureInternal,
		Info:         info,
	}
}
