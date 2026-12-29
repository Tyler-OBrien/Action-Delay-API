// Package ready tells systemd or Podman that the program is working. An update that never gets
// this far goes back to the version before.
package ready

import (
	"net"
	"os"
	"strings"
)

// Tell reports that the program is ready. Without NOTIFY_SOCKET nobody asked, and it does nothing.
func Tell() error {
	path := os.Getenv("NOTIFY_SOCKET")
	if path == "" {
		return nil
	}
	if strings.HasPrefix(path, "@") { // an abstract socket
		path = "\x00" + path[1:]
	}
	conn, err := net.DialUnix("unixgram", nil, &net.UnixAddr{Name: path, Net: "unixgram"})
	if err != nil {
		return err
	}
	defer conn.Close()
	_, err = conn.Write([]byte("READY=1"))
	return err
}
