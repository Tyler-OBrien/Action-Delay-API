// Package buildinfo holds what the binary was built from.
package buildinfo

import "runtime/debug"

// Version is set at build time with -ldflags "-X action-delay-services/internal/buildinfo.Version=...".
var Version = "dev"

// GoVersion is the Go release the binary was built with.
func GoVersion() string {
	if info, ok := debug.ReadBuildInfo(); ok {
		return info.GoVersion
	}
	return "unknown"
}
