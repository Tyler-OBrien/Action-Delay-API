# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

All commands run from `Action-Delay-Api-Worker-v2/` (the Go module root).

```bash
# Build
go build -o worker .

# Run all tests
go test ./...

# Run a single test or package
go test ./services/... -run TestCSharpRandom
go test ./config/...

# Run with a config file
./worker -config appsettings.json
```

## Architecture

The worker has two independent runtime modes that can run simultaneously:

- **NATS worker** — subscribes to `HTTP-{location}`, `DNS-{location}`, `PING-{location}` subjects and processes requests from the message bus. Publishes `started` and, on `SIGUSR1`, `leaving` on `WORKER.{location}` for the health checks
- **HTTP server** — exposes `POST /http`, `POST /DNS`, `POST /ICMP`, `GET /health` REST endpoints

Both modes call the same service layer (`services/http.go`, `services/dns.go`, `services/ping.go`). The entry point in `main.go` starts whichever modes are configured.

### Request Flow (NATS path)

```
NATS message → worker/worker.go
  → detect Comp header → zstd decompress (with embedded customdict.zstd)
  → JSON unmarshal to models.HTTPRequest / DNSRequest / PingRequest
  → services/http.go | dns.go | ping.go
  → JSON marshal response → optionally zstd compress → msg.Respond()
```

### Request Flow (HTTP server path)

```
POST /http → server/server.go
  → validate Action-Delay-Proxy-Secret header
  → map Action-Delay-Proxy-* headers to models.HTTPRequest
  → services/http.go
  → JSON response
```

### Key Design Points

**Compression:** NATS messages may be Zstd-compressed. The presence of a `Comp` key in the NATS message headers signals this. An embedded `customdict.zstd` file is used as a shared dictionary for better compression ratios. Encoder/decoder instances are pooled via `sync.Pool` in `worker/worker.go`.

**DNS resolution:** `services/resolver.go` handles IPv4/IPv6 preference. When `NetType=Either`, it fires A and AAAA queries concurrently and prioritizes IPv6 results. The resolver is used by both the HTTP service (for `DNSResolveOverride`) and the ping service. It never uses the host's resolvers: it asks 1.1.1.1 and then Control D, or the config's `DNSResolvers` (set in Brussels, where 1.1.1.1 stops on 2027-01-09).

**CSharpRandom:** `services/csharp_random.go` reimplements .NET `System.Random`'s subtractive generator exactly. This is intentional — it ensures `RandomBytesBody` with a given seed produces the same bytes as the original C# worker.

**Config compatibility:** The config loader in `config/config.go` parses `appsettings.json` (C#/Kestrel format with a `Base` section and nested `Kestrel.Endpoints`); a `.yaml`/`.yml` path is refused. It tolerates trailing commas and duplicate JSON keys to remain compatible with .NET config conventions.

**Probe targets:** `checkTargets`/`targetAllowed` in `services/resolver.go` refuse non-public addresses (loopback, private, link-local, CGNAT) for IP-literal targets, `DNSResolveOverride`, DNS servers and DNS answers, except CIDRs in `AllowedPrivateTargets`. The services' tests allow loopback in `TestMain` (`services/target_test.go`); the e2e worker allows its compose network.

**Public probes:** a request with `Public: true` comes from a stranger through the public probe site (`looking-glass` in `Action-Delay-API-Go-Services`). `services/public.go` holds its fixed rules: GET/HEAD on ports 80 and 443, a rebuilt request (no caller headers, body or overrides), one try, 10 s, the body read stops at 2 MB and is never returned, never this host's own addresses or the request's `BlockedTargets`, and 4 at once. The reply repeats `Public`, which is how the service tells a worker that applies the rules from an older one that ignored the flag, so never drop it. Core never sets the flag; its replies must not gain fields. `e2e/public` checks the rules against a real worker.

**HTTP transport:** Two transports exist in `services/http.go` — a pooled one (connection reuse, 90s idle timeout, 100 max idle) and a single-use one (1s idle timeout). Which is used depends on `HTTPRequest.EnableConnectionReuse`.
