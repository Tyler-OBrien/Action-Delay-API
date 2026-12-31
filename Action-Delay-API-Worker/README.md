# Action Delay API Worker (Go)

A Go rewrite of the Action Delay API Worker - a distributed worker that handles HTTP, DNS, and ICMP ping requests via NATS messaging and HTTP endpoints.

## Features

- **NATS Integration**: Subscribes to HTTP, DNS, and PING subjects for distributed request handling
- **HTTP Proxy**: Performs HTTP requests with configurable options (retries, timeouts, compression)
- **DNS Lookups**: Performs DNS queries with NSID support
- **ICMP Ping**: Performs ping requests with configurable count and timeout
- **Zstd Compression**: Supports zstd compressed NATS messages
- **HTTP API**: Exposes HTTP endpoints for direct request handling

## Building

```bash
go build -o worker .
```

## Configuration

The worker reads an `appsettings.json` (the C# worker's format; YAML is not supported):

```json
{
  "Base": {
    "SENTRY_DSN": "",
    "NATSConnectionURLs": ["nats://127.0.0.1:4222"],
    "NATSCredentialsFile": "",
    "location": "NY",
    "NodeName": "",
    "HttpRequestSecret": "your-secret",
    "EnableLogsForAllRequests": false,
    "DisableLogsForErrors": false,
    "AllowedPrivateTargets": [],
    "DNSResolvers": []
  },
  "Kestrel": {
    "Endpoints": {
      "Http": { "Url": "http://127.0.0.1:7843", "Protocols": "Http1AndHttp2" }
    }
  }
}
```

- `NATSCredentialsFile`: a NATS `.creds` file (JWT + nkey seed) to authenticate with; none when empty.
- `AllowedPrivateTargets`: probes refuse loopback, private, link-local and CGNAT addresses (the
  host's metadata endpoint, local services, the tailnet), whether given as an IP literal, a
  `DNSResolveOverride`, a DNS server or a DNS answer. List CIDRs here to allow some, e.g. a test network.
- `DNSResolvers`: IP addresses of the resolvers that look up probe targets, tried in order. When empty,
  Google (`8.8.8.8`), Quad9 (`9.9.9.11`) and then Control D (`76.76.2.0`). The host's own resolvers are never used for probes.

## Running

```bash
./worker -config appsettings.json
```

## HTTP API

### POST /http
Proxy HTTP requests with headers:
- `Action-Delay-Proxy-Secret`: Authentication secret
- `Action-Delay-Proxy-URL`: Target URL
- `Action-Delay-Proxy-Header-*`: Headers to forward
- `Action-Delay-Proxy-TimeoutMs`: Request timeout
- `Action-Delay-Proxy-NetType`: 0=Either, 1=IPv4, 2=IPv6
- `Action-Delay-Proxy-Method`: HTTP method (0=GET, 1=POST, etc.)

### POST /DNS
Perform DNS lookups with headers:
- `Action-Delay-Proxy-Secret`: Authentication secret
- `Action-Delay-Proxy-QueryName`: Domain to query
- `Action-Delay-Proxy-QueryType`: Record type (A, AAAA, TXT, etc.)
- `Action-Delay-Proxy-DnsServer`: DNS server to use

### POST /ICMP
Perform ICMP ping with headers:
- `Action-Delay-Proxy-Secret`: Authentication secret
- `Action-Delay-Proxy-HostName`: Host to ping
- `Action-Delay-Proxy-PingCount`: Number of pings
- `Action-Delay-Proxy-TimeoutMs`: Timeout in milliseconds

## NATS Subjects

The worker subscribes to:
- `HTTP-{location}`: HTTP requests
- `DNS-{location}`: DNS requests
- `PING-{location}`: Ping requests

It tells the health checks about itself on `WORKER.{location}`: `started` when it starts, and `leaving` when it gets the signal `SIGUSR1`.
Send that about a minute and a half before a planned restart of the machine, so that the location is off the roster by then:

```bash
podman kill --signal USR1 adp-worker
```

## Ready

Once it's connected to NATS, the worker tells systemd or Podman that it's ready (`Type=notify`, `Notify=true`).

## Docker

```bash
docker build -t action-delay-worker .
docker run -v $(pwd)/appsettings.json:/app/appsettings.json action-delay-worker
```
