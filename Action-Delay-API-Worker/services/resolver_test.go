package services

import (
	"context"
	"testing"
	"time"

	"action-delay-api-worker/models"
)

func TestResolveWithNetType(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// Test resolving a well-known domain - should get both A and AAAA
	ips, err := ResolveWithNetType(ctx, "one.one.one.one", nil)
	if err != nil {
		t.Skipf("Skipping test due to network error: %v", err)
	}
	if len(ips) == 0 {
		t.Error("Expected at least one IP address")
	}
}

func TestResolveWithNetTypeIPv4(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	netType := models.NetTypeIPv4
	ips, err := ResolveWithNetType(ctx, "one.one.one.one", &netType)
	if err != nil {
		t.Skipf("Skipping test due to network error: %v", err)
	}

	if len(ips) == 0 {
		t.Skip("No IPv4 addresses returned")
	}

	for _, ip := range ips {
		if ip.To4() == nil {
			t.Errorf("Expected IPv4 address, got: %s", ip.String())
		}
	}
}

func TestResolveWithNetTypeIPv6(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	netType := models.NetTypeIPv6
	ips, err := ResolveWithNetType(ctx, "one.one.one.one", &netType)
	if err != nil {
		t.Skipf("Skipping IPv6 test: %v", err)
	}

	if len(ips) == 0 {
		t.Skip("No IPv6 addresses returned")
	}

	for _, ip := range ips {
		if ip.To4() != nil {
			t.Errorf("Expected IPv6 address, got IPv4: %s", ip.String())
		}
	}
}

func TestResolveWithNetTypeDirectIP(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// Test that direct IP addresses are returned as-is
	ips, err := ResolveWithNetType(ctx, "1.1.1.1", nil)
	if err != nil {
		t.Fatalf("Failed to resolve IP: %v", err)
	}
	if len(ips) != 1 {
		t.Errorf("Expected 1 IP, got %d", len(ips))
	}
	if ips[0].String() != "1.1.1.1" {
		t.Errorf("Expected 1.1.1.1, got %s", ips[0].String())
	}
}

func TestResolveWithCustomDNSServer(t *testing.T) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	// Test with custom DNS server (Google DNS)
	ips, err := ResolveWithNetTypeAndServer(ctx, "one.one.one.one", nil, "8.8.8.8")
	if err != nil {
		t.Skipf("Skipping test due to network error: %v", err)
	}
	if len(ips) == 0 {
		t.Error("Expected at least one IP address")
	}
}
