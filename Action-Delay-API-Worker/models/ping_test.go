package models

import "testing"

func TestFailedPingResponse(t *testing.T) {
	resp := FailedPingResponse("network error")

	if resp.WasSuccess {
		t.Error("WasSuccess should be false")
	}
	if !resp.ProxyFailure {
		t.Error("ProxyFailure should be true")
	}
	if resp.Info != "network error" {
		t.Errorf("Info = %q, want %q", resp.Info, "network error")
	}
	if resp.ResponseTimeMsAvg != 0 {
		t.Errorf("ResponseTimeMsAvg = %f, want 0", resp.ResponseTimeMsAvg)
	}
}
