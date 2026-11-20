package worker

import (
	"context"
	"log/slog"
	"os"
	"testing"

	"action-delay-api-worker/config"

	"github.com/klauspost/compress/zstd"
	"github.com/nats-io/nats.go"
)

// A small message that decompresses past natsMaxDecodedSize is refused instead of being expanded
// (an unbounded decode can run the node out of memory).
func TestDecompress_RefusesOversizedMessage(t *testing.T) {
	w := NewWithDict(&config.Config{Location: "TEST", DisableLogsForErrors: true}, slog.New(slog.DiscardHandler), nil)
	enc, err := zstd.NewWriter(nil)
	if err != nil {
		t.Fatal(err)
	}
	bomb := enc.EncodeAll(make([]byte, 2*natsMaxDecodedSize), nil)
	msg := &nats.Msg{Subject: "HTTP-TEST", Data: bomb, Header: nats.Header{"Comp": []string{"1"}}}

	if got := w.decompress(msg); len(got) > natsMaxDecodedSize {
		t.Fatalf("decompressed to %d bytes, want the oversized message refused", len(got))
	}

	small := []byte(`{"URL":"http://example.com"}`)
	msg.Data = enc.EncodeAll(small, nil)
	if got := w.decompress(msg); string(got) != string(small) {
		t.Fatalf("decompress = %q, want %q", got, small)
	}
}

func TestRedactURL(t *testing.T) {
	for in, want := range map[string]string{
		"nats://host:4222":              "nats://host:4222",
		"nats://user:pass@host:4222":    "nats://redacted@host:4222",
		"nats://s3cr3t-token@host:4222": "nats://redacted@host:4222",
		"tls://u:p@ss@host:4222":        "tls://redacted@host:4222",
		"user:pass@host:4222":           "redacted@host:4222",
	} {
		if got := redactURL(in); got != want {
			t.Errorf("redactURL(%q) = %q, want %q", in, got, want)
		}
	}
}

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
