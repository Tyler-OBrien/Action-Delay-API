# Action-Delay-API-HealthChecks-v2

Location roster health checks. Probes every configured edge location over NATS, per address family, and serves the resulting roster on loopback. Runs on every machine.

A location is probed against several independent HTTP providers and only counts as down when all of them fail. Locations are disabled after 4 failed cycles and re-enabled after 6 good ones. If over 80% fail at once, the fault is assumed to be local and the configured roster is served unchanged.

## Endpoints

Served on `127.0.0.1:5199` with no authentication: the loopback bind is the access control.

| Route | Returns |
|---|---|
| `GET /locations` | The roster, in the shape of Core's `Locations` config (`?include=url` adds each location's HTTP endpoint) |
| `GET /internal/locations` | The roster plus the measurements behind it; the REST API reads this for `/v2/locations` |
| `GET /internal/health` | Status summary; 503 while warming up or serving config instead of measurements |

## Configuration

Copy `config.example.yaml` to `config.yaml` and fill in the real probe targets and locations. `config.yaml` is gitignored because it names internal hosts; it is the same on every host. Any key can be overridden by environment variable (`roster.listen_port` → `ROSTER_LISTEN_PORT`). Per-host values and secrets (`LOCATION_NAME`, `SLACK_WEBHOOK_URL`, `SENTRY_DSN`) go in the environment, never in `config.yaml`.

## Build and run

```sh
make test            # go test ./...
make check           # fmt, vet, test
go run ./cmd/healthchecks
make deploy-bundle   # static linux/amd64 binary into deploy/
```

Binaries are build output and are gitignored. See [deploy/README.md](deploy/README.md) for the systemd install and what each status means.
