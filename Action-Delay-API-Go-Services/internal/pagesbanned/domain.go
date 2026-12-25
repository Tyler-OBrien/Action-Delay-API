package pagesbanned

import (
	"errors"
	"net"
	"net/url"
	"strings"

	"golang.org/x/net/idna"
	"golang.org/x/net/publicsuffix"
)

// Domain is a hostname split by the Public Suffix List.
type Domain struct {
	Hostname    string // www.example.co.uk
	Registrable string // example.co.uk
	Suffix      string // co.uk
	Subdomain   string // www
}

// ErrNotADomain means the host is not a name under a known public suffix.
var ErrNotADomain = errors.New("not a domain under a known public suffix")

// toASCII converts international names to their xn-- form. Underscores are let through, they are
// common in the names people check.
var toASCII = idna.New(idna.MapForLookup(), idna.StrictDomainName(false))

// HostOf takes what a person typed (a hostname, a hostname with a port, or a whole URL) and
// returns the host in it, lower case.
func HostOf(input string) (string, error) {
	input = strings.TrimSpace(input)
	if !strings.Contains(input, "://") {
		input = "https://" + input
	}
	parsed, err := url.Parse(input)
	if err != nil {
		var urlErr *url.Error
		if errors.As(err, &urlErr) {
			err = urlErr.Err // without the echo of the input
		}
		return "", err
	}
	host := strings.ToLower(parsed.Hostname())
	if host == "" {
		return "", errors.New("the hostname could not be parsed")
	}
	return host, nil
}

// ParseDomain splits a host by the Public Suffix List (ICANN and private sections, as built into
// golang.org/x/net). It fails for IP addresses, single labels, unknown top-level domains and
// names that are themselves a public suffix.
func ParseDomain(host string) (Domain, error) {
	host = strings.TrimSuffix(host, ".")
	if net.ParseIP(host) != nil {
		return Domain{}, ErrNotADomain
	}
	ascii, err := toASCII.ToASCII(host)
	if err != nil || ascii == "" || len(ascii) > 253 {
		return Domain{}, ErrNotADomain
	}
	for _, label := range strings.Split(ascii, ".") {
		if !validLabel(label) {
			return Domain{}, ErrNotADomain
		}
	}
	suffix, icann := publicsuffix.PublicSuffix(ascii)
	if !icann && !strings.Contains(suffix, ".") {
		// Not in the list at all: the library falls back to the last label.
		return Domain{}, ErrNotADomain
	}
	registrable, err := publicsuffix.EffectiveTLDPlusOne(ascii)
	if err != nil {
		return Domain{}, ErrNotADomain
	}
	return Domain{
		Hostname:    ascii,
		Registrable: registrable,
		Suffix:      suffix,
		Subdomain:   strings.TrimSuffix(strings.TrimSuffix(ascii, registrable), "."),
	}, nil
}

func validLabel(label string) bool {
	if label == "" || len(label) > 63 {
		return false
	}
	for _, c := range label {
		switch {
		case c >= 'a' && c <= 'z', c >= '0' && c <= '9', c == '-', c == '_':
		default:
			return false
		}
	}
	return true
}
