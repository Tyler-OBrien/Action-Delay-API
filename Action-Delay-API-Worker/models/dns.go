package models

import "time"

type DNSRequest struct {
	QueryName   string   `json:"QueryName"`
	QueryType   string   `json:"QueryType"`
	DnsServer   string   `json:"DnsServer"`
	RequestNSID *bool    `json:"RequestNSID,omitempty"`
	TimeoutMs   *int     `json:"TimeoutMs,omitempty"`
	NetType     *NetType `json:"NetType,omitempty"`
	Public      bool     `json:"Public,omitempty"` // see HTTPRequest.Public
}

type DNSResponse struct {
	QueryName      string      `json:"QueryName"`
	QueryType      string      `json:"QueryType"`
	ResponseCode   string      `json:"ResponseCode"`
	ProxyFailure   bool        `json:"ProxyFailure,omitempty"`
	FailureKind    string      `json:"FailureKind,omitempty"`
	Answers        []DNSAnswer `json:"Answers"`
	NSID           string      `json:"NSID,omitempty"`
	Info           string      `json:"Info,omitempty"`
	ResponseUTC    *time.Time  `json:"ResponseUTC,omitempty"`
	ResponseTimeMs *float64    `json:"ResponseTimeMs,omitempty"`
	Public         bool        `json:"Public,omitempty"`
}

type DNSAnswer struct {
	DomainName  string `json:"DomainName"`
	TTL         int    `json:"TTL"`
	RecordType  string `json:"RecordType"`
	RecordClass string `json:"RecordClass"`
	Value       string `json:"Value"`
}

func NewDNSResponse() *DNSResponse {
	now := time.Now().UTC()
	return &DNSResponse{
		Answers:     make([]DNSAnswer, 0),
		ResponseUTC: &now,
	}
}

func FailedDNSResponse(queryName, queryType, info string) *DNSResponse {
	resp := NewDNSResponse()
	resp.QueryName = queryName
	resp.QueryType = queryType
	resp.ResponseCode = "ServerFailure"
	resp.ProxyFailure = true
	resp.FailureKind = FailureInternal
	resp.Info = info
	return resp
}
