package worker

import (
	"context"
	"log/slog"
	"os"
	"testing"

	"action-delay-api-worker/config"

	"github.com/nats-io/nats.go"
)

// A panic while handling one message must fail that request, not the worker process.
func TestHandleMessage_RecoversPanic(t *testing.T) {
	w := NewWithDict(&config.Config{Location: "TEST"}, slog.New(slog.DiscardHandler), nil)
	msg := &nats.Msg{Subject: "HTTP-TEST", Data: []byte(`{"URL":"http://example.com"}`)}

	var failed string
	handleMessage(w, msg,
		func(context.Context, *struct{ URL string }) any { panic("boom") },
		func(s string) any { failed = s; return s },
	)
	if failed != "Unhandled Exception :(" {
		t.Fatalf("fail reply = %q, want the unhandled exception reply", failed)
	}
}

func TestResolvConfNameservers(t *testing.T) {
	path := t.TempDir() + "/resolv.conf"
	_ = os.WriteFile(path, []byte("# comment\nnameserver 1.1.1.1\nnameserver 100.100.100.100\nsearch example.ts.net\n"), 0o644)
	got := resolvConfNameservers(path)
	if len(got) != 2 || got[0] != "1.1.1.1" || got[1] != "100.100.100.100" {
		t.Fatalf("got %v", got)
	}
}
