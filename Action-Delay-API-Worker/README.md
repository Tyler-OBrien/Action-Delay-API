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

Create a `config.yaml` file:

```yaml
sentry_dsn: ""
nats_connection_urls:
  - "nats://127.0.0.1:4222"
location: "NY"
node_name: ""
http_request_secret: "your-secret"
http_listen_addr: ":7843"
enable_logs_for_all_requests: false
disable_logs_for_errors: false
```

## Running

```bash
./worker -config config.yaml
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

## Docker

```bash
docker build -t action-delay-worker .
docker run -v $(pwd)/config.yaml:/app/config.yaml action-delay-worker
```
