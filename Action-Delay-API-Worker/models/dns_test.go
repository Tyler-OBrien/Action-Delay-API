package models

import "testing"

func TestNewDNSResponse(t *testing.T) {
	resp := NewDNSResponse()
	if resp == nil {
		t.Fatal("NewDNSResponse returned nil")
	}
	if resp.Answers == nil {
		t.Error("Answers should be initialized")
	}
	if len(resp.Answers) != 0 {
		t.Error("Answers should be empty")
	}
	if resp.ResponseUTC == nil {
		t.Error("ResponseUTC should be set")
	}
}

func TestFailedDNSResponse(t *testing.T) {
	resp := FailedDNSResponse("example.com", "A", "test error")

	if resp.QueryName != "example.com" {
		t.Errorf("QueryName = %q, want %q", resp.QueryName, "example.com")
	}
	if resp.QueryType != "A" {
		t.Errorf("QueryType = %q, want %q", resp.QueryType, "A")
	}
	if resp.ResponseCode != "ServerFailure" {
		t.Errorf("ResponseCode = %q, want %q", resp.ResponseCode, "ServerFailure")
	}
	if !resp.ProxyFailure {
		t.Error("ProxyFailure should be true")
	}
	if resp.Info != "test error" {
		t.Errorf("Info = %q, want %q", resp.Info, "test error")
	}
}
