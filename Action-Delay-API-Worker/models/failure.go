package models

// Probe failure kinds, matching Core's ProbeFailureKind
// (Action-Delay-API-Core/Models/NATS/Responses/ProbeFailureKind.cs). Core reads FailureKind to tell
// "the target did not answer in time" (counted against the target) from failures on our side.
const (
	FailureTimeout      = "timeout"
	FailureConnect      = "connect"
	FailureDNS          = "dns"
	FailureTLS          = "tls"
	FailureProtocol     = "protocol"
	FailureBodyTooLarge = "body_too_large"
	FailureInternal     = "internal"

	// Only for Public probes (services/public.go).
	FailureRefused = "refused" // the target or the request is not allowed
	FailureBusy    = "busy"    // too many public probes at once here
)
