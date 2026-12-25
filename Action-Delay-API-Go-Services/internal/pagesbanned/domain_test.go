package pagesbanned

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestHostOf(t *testing.T) {
	for input, want := range map[string]string{
		"example.com":      "example.com",
		"  Example.COM  ":  "example.com",
		"example.com:8443": "example.com",
		"https://Dash.CloudFlare.com:8443/path?x": "dash.cloudflare.com",
		"http://example.com/a/b":                  "example.com",
		"example.com/path":                        "example.com",
	} {
		got, err := HostOf(input)
		require.NoError(t, err, input)
		assert.Equal(t, want, got, input)
	}
	for _, input := range []string{"not a domain", "https://", "://"} {
		_, err := HostOf(input)
		assert.Error(t, err, input)
	}
}

func TestParseDomain(t *testing.T) {
	for host, want := range map[string]Domain{
		"example.com":         {"example.com", "example.com", "com", ""},
		"www.example.co.uk":   {"www.example.co.uk", "example.co.uk", "co.uk", "www"},
		"a.b.example.com.":    {"a.b.example.com", "example.com", "com", "a.b"},
		"foo.pages.dev":       {"foo.pages.dev", "foo.pages.dev", "pages.dev", ""},
		"x.foo.workers.dev":   {"x.foo.workers.dev", "foo.workers.dev", "workers.dev", "x"},
		"dash.cloudflare.com": {"dash.cloudflare.com", "cloudflare.com", "com", "dash"},
		"bücher.de":           {"xn--bcher-kva.de", "xn--bcher-kva.de", "de", ""},
		"_acme.example.com":   {"_acme.example.com", "example.com", "com", "_acme"},
	} {
		got, err := ParseDomain(host)
		require.NoError(t, err, host)
		assert.Equal(t, want, got, host)
	}
	// Each of these was answered "Not a valid hostname" by the live .NET service.
	for _, host := range []string{"pages.dev", "foo.notarealtld", "localhost", "1.2.3.4", "com", "co.uk",
		"", "::1", "a..example.com", "exa mple.com", "*.example.com"} {
		_, err := ParseDomain(host)
		assert.ErrorIs(t, err, ErrNotADomain, host)
	}
}

func TestBans(t *testing.T) {
	// The live Bans.txt has Windows line endings and one entry in capitals.
	path := filepath.Join(t.TempDir(), "Bans.txt")
	require.NoError(t, os.WriteFile(path, []byte("one.example\r\nTWO.example\r\n\r\n three.example \r\n"), 0o600))
	bans, err := LoadBans(path)
	require.NoError(t, err)
	assert.Equal(t, 3, bans.Len())
	assert.True(t, bans.Soft("one.example"))
	assert.True(t, bans.Soft("two.EXAMPLE"))
	assert.True(t, bans.Soft("three.example"))
	assert.False(t, bans.Soft("four.example"))

	assert.True(t, Hard("CloudFlare.com"))
	assert.True(t, Hard("chaika.me"))
	assert.False(t, Hard("example.com"))
	assert.True(t, SuffixBanned("pages.dev"))
	assert.True(t, SuffixBanned("trycloudflare.com"))
	assert.False(t, SuffixBanned("com"))

	_, err = LoadBans(filepath.Join(t.TempDir(), "missing.txt"))
	assert.ErrorIs(t, err, os.ErrNotExist)
}
