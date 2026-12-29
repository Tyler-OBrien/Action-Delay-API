package ready

import (
	"net"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestTell(t *testing.T) {
	t.Setenv("NOTIFY_SOCKET", "")
	if err := Tell(); err != nil {
		t.Fatalf("without a socket: %v", err)
	}

	dir, err := os.MkdirTemp("/tmp", "ready") // t.TempDir is too long for a socket's name on macOS
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.RemoveAll(dir) })
	path := filepath.Join(dir, "s")
	socket, err := net.ListenUnixgram("unixgram", &net.UnixAddr{Name: path, Net: "unixgram"})
	if err != nil {
		t.Fatal(err)
	}
	defer socket.Close()
	t.Setenv("NOTIFY_SOCKET", path)
	if err := Tell(); err != nil {
		t.Fatal(err)
	}
	_ = socket.SetReadDeadline(time.Now().Add(2 * time.Second))
	got := make([]byte, 64)
	n, err := socket.Read(got)
	if err != nil || string(got[:n]) != "READY=1" {
		t.Fatalf("got %q, %v", got[:n], err)
	}
}
