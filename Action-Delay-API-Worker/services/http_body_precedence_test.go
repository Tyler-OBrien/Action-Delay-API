package services

import (
	"context"
	"encoding/base64"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"

	"action-delay-api-worker/config"
	"action-delay-api-worker/models"
)

func TestHTTPBodyPrecedence_BodyThenBase64ThenRandom(t *testing.T) {
	logger := slog.New(slog.DiscardHandler)
	svc := NewHTTPService(&config.Config{Location: "TEST"}, logger)

	var gotBody atomic.Value // stores []byte
	ts := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		gotBody.Store(b)
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write([]byte("ok"))
	}))
	defer ts.Close()

	method := models.MethodPOST

	// Case 1: Body only
	{
		gotBody.Store([]byte(nil))
		req := &models.HTTPRequest{
			URL:    ts.URL,
			Method: &method,
			Body:   []byte("body"),
		}
		_ = svc.PerformRequest(context.Background(), req)
		bAny := gotBody.Load()
		b, _ := bAny.([]byte)
		if string(b) != "body" {
			t.Fatalf("expected body=%q, got %q", "body", string(b))
		}
	}

	// Case 2: Body present BUT Base64Body should override (matches C#)
	{
		gotBody.Store([]byte(nil))
		b64 := base64.StdEncoding.EncodeToString([]byte("base64"))
		req := &models.HTTPRequest{
			URL:        ts.URL,
			Method:     &method,
			Body:       []byte{}, // non-nil, but should be overridden
			Base64Body: b64,
		}
		_ = svc.PerformRequest(context.Background(), req)
		bAny := gotBody.Load()
		b, _ := bAny.([]byte)
		if string(b) != "base64" {
			t.Fatalf("expected body=%q, got %q", "base64", string(b))
		}
	}

	// Case 3: RandomBytesBody overrides both Body and Base64Body (matches C#)
	{
		gotBody.Store([]byte(nil))
		randomLen := 16
		seed := 123
		b64 := base64.StdEncoding.EncodeToString([]byte("base64"))
		req := &models.HTTPRequest{
			URL:             ts.URL,
			Method:          &method,
			Body:            []byte("body"),
			Base64Body:      b64,
			RandomBytesBody: &randomLen,
			RandomSeed:      &seed,
		}
		_ = svc.PerformRequest(context.Background(), req)
		bAny := gotBody.Load()
		b, _ := bAny.([]byte)
		if len(b) != randomLen {
			t.Fatalf("expected random body length=%d, got %d", randomLen, len(b))
		}
		// Body should not equal the previous options
		if string(b) == "body" || string(b) == "base64" {
			t.Fatalf("expected random bytes body, got %q", string(b))
		}
	}
}
