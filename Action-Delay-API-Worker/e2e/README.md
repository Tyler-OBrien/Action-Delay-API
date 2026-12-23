# Worker parity e2e

Runs the C# worker and this Go worker side by side and sends both the same requests over NATS,
comparing every field Core reads plus timing medians.

    git worktree add /tmp/adp-csharp dcd7c6b   # the C# worker, from before the Go worker replaced it
    ./build.sh /tmp/adp-csharp/Action-Delay-API-Worker   # certs, harness, both workers (needs Docker, Go, the .NET 11 SDK)
    docker compose up -d --build
    bin/driver                       # full comparison (plain JSON)
    bin/driver -comp ../customdict.zstd   # same, zstd + dictionary like Core sends
    bin/driver -only tls -dump       # one group, print raw responses
    bin/load                         # concurrency bursts; `bin/load scale` for 1..40
    docker compose down

Stack (network 172.30.0.0/24 + fd00:ad0:e2e::/64): `nats`, `fakedns` (172.30.0.53: scripted
*.test names, real names forwarded after 250ms), `testsrv` (172.30.0.80: :8080 HTTP, :8443 TLS
h2 + h3), `networker` (location NETE, REST on 127.0.0.1:17843) and `goworker` (GOE, 127.0.0.1:27843).
The C# image adds libmsquic so its HTTP/3 can be compared; fleet nodes do not have it.

Known differences Core does not depend on: HTTP/1.1 header-name casing (C# keeps the server's,
Go reports lower case), Go fills Info with a timing breakdown, REST JSON casing. Docker Desktop
drops IPv6 UDP, so IPv6-resolver DNS cases are left out and real-site HTTP/3 depends on QUIC
falling back to IPv4.

## Public probe rules

`public/` attacks a real Go worker with `Public: true` requests: endless, oversized, compressed and
drip-fed bodies, private and own addresses, other ports, and too many at once. It doesn't need the
C# worker:

    ./build.sh && docker compose up -d nats fakedns testsrv goworker && ./bin/public
