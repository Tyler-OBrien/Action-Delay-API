// Package pagesbanned is the service behind pages.cloudflare.chaika.me: it tells someone whether
// Cloudflare refuses their hostname as a custom hostname, by adding it to a test zone, reading
// back the verification errors and removing it again.
package pagesbanned

import (
	"bufio"
	"os"
	"strings"
)

// hardBans are registrable domains that are never tested.
var hardBans = set(
	"cloudflare.com", "cfops.net", "cloudflare.net", "microsoft.com", "google.com", "cfdata.org",
	"workers.dev", "pages.dev", "r2.dev", "cf.dev", "cloudflare-dns.com", "one.one.one.one",
	"cloudflare.dev", "cloudflareresearch.com", "chaika.me",
)

// suffixBans are public suffixes Cloudflare itself hands out names under.
var suffixBans = set(
	"cf-ipfs.com", "cloudflare-ipfs.com", "trycloudflare.com", "pages.dev", "r2.dev", "workers.dev",
	"cloudflare.dev",
)

func set(names ...string) map[string]struct{} {
	out := make(map[string]struct{}, len(names))
	for _, name := range names {
		out[strings.ToLower(name)] = struct{}{}
	}
	return out
}

// Bans answers whether a name may be tested.
type Bans struct {
	soft map[string]struct{}
}

// LoadBans reads the soft ban list: one registrable domain a line, matched without regard to case.
// The live file has Windows line endings.
func LoadBans(path string) (*Bans, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	bans := &Bans{soft: map[string]struct{}{}}
	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		if line := strings.ToLower(strings.TrimSpace(scanner.Text())); line != "" {
			bans.soft[line] = struct{}{}
		}
	}
	return bans, scanner.Err()
}

// Len is the number of soft bans loaded.
func (b *Bans) Len() int { return len(b.soft) }

// Soft reports whether the registrable domain is on the soft ban list.
func (b *Bans) Soft(domain string) bool {
	_, ok := b.soft[strings.ToLower(domain)]
	return ok
}

// Hard reports whether the registrable domain is one that is never tested.
func Hard(domain string) bool {
	_, ok := hardBans[strings.ToLower(domain)]
	return ok
}

// SuffixBanned reports whether the public suffix is one of Cloudflare's own.
func SuffixBanned(suffix string) bool {
	_, ok := suffixBans[strings.ToLower(suffix)]
	return ok
}
