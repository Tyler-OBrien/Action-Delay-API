package models

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

func TestNewHTTPResponse(t *testing.T) {
	resp := NewHTTPResponse()
	if resp == nil {
		t.Fatal("NewHTTPResponse returned nil")
	}
	if resp.Headers == nil {
		t.Error("Headers should be initialized")
	}
	if resp.ResponseUTC == nil {
		t.Error("ResponseUTC should be set")
	}
	if time.Since(*resp.ResponseUTC) > time.Second {
		t.Error("ResponseUTC should be recent")
	}
}

func TestFailedHTTPResponse(t *testing.T) {
	resp := FailedHTTPResponse("test error")

	if resp.WasSuccess {
		t.Error("WasSuccess should be false")
	}
	if resp.StatusCode != 502 {
		t.Errorf("StatusCode = %d, want 502", resp.StatusCode)
	}
	if !resp.ProxyFailure {
		t.Error("ProxyFailure should be true")
	}
	if resp.Info != "test error" {
		t.Errorf("Info = %q, want %q", resp.Info, "test error")
	}
}

// Core dereferences Headers and Body without null checks, so failure responses must
// carry {} and "" (as .NET does) rather than omitting them.
func TestFailureResponsesSerializeHeadersAndBody(t *testing.T) {
	for name, resp := range map[string]*HTTPResponse{
		"timeout": TimeoutHTTPResponse("Timeout of 10000 :("),
		"failed":  FailedHTTPResponse("test error"),
	} {
		t.Run(name, func(t *testing.T) {
			b, err := json.Marshal(resp)
			if err != nil {
				t.Fatal(err)
			}
			for _, want := range []string{`"Headers":{}`, `"Body":""`} {
				if !strings.Contains(string(b), want) {
					t.Errorf("%s missing %s", b, want)
				}
			}
		})
	}
}

func TestMethodTypeString(t *testing.T) {
	tests := []struct {
		method MethodType
		want   string
	}{
		{MethodGET, "GET"},
		{MethodPOST, "POST"},
		{MethodPUT, "PUT"},
		{MethodPATCH, "PATCH"},
		{MethodDELETE, "DELETE"},
		{MethodOPTIONS, "OPTIONS"},
		{MethodHEAD, "HEAD"},
		{MethodType(99), "GET"}, // Unknown defaults to GET
	}

	for _, tt := range tests {
		t.Run(tt.want, func(t *testing.T) {
			got := tt.method.String()
			if got != tt.want {
				t.Errorf("MethodType(%d).String() = %q, want %q", tt.method, got, tt.want)
			}
		})
	}
}
