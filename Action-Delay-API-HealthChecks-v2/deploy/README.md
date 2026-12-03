# Deploying the location roster health check service

Probes every configured edge location per address family over NATS, races several independent
HTTP providers, and serves the resulting roster on `127.0.0.1:5199` for `Action-Delay-API-Core`
to poll. Runs on every machine.

## Contents

| File | Installed to |
|---|---|
| `action-delay-healthchecks` | `/opt/action-delay-api-healthchecks-v2/action-delay-healthchecks` (static linux/amd64) |
| `config.yaml` | `/opt/action-delay-api-healthchecks-v2/config.yaml` — fleet-identical |
| `env.example` | `/opt/action-delay-api-healthchecks-v2/env` — per host, **not** overwritten on upgrade |
| `action-delay-healthchecks.service` | `/etc/systemd/system/` |

State lives at `/var/lib/action-delay-healthchecks/roster-state.json`, created and owned by
systemd's `StateDirectory=`.

## Install

```sh
scp -r deploy/ host:/tmp/adp-hc && ssh host
sudo /tmp/adp-hc/install.sh

sudo vi /opt/action-delay-api-healthchecks-v2/env      # set LOCATION_NAME
sudo systemctl enable --now action-delay-healthchecks
```

Re-running `install.sh` upgrades in place: it replaces the binary and config, keeps `env`, and
restarts the service only if it was already running.

## Endpoints

| Route | For | Payload |
|---|---|---|
| `GET /locations` | consumers | `GeneratedAtUtc`, `Status`, and the roster in the same shape as the old `Base.Locations` config |
| `GET /locations?include=url` | consumers off NATS | the same, plus each location's `url` |
| `GET /internal/locations` | humans | the same roster plus what was measured to arrive at it |
| `GET /internal/health` | supervisors | status summary; 503 when serving config rather than measurements |

`/locations` is what `Action-Delay-API-Core` polls. Each entry looks like a config entry, so it
deserializes straight into Core's `List<Location>` with no mapping:

```json
{ "Name": "HKG", "Disabled": false, "NetType": 1 }
```

Locations removed by health stay in the list with `"Disabled": true` — consumers need to see that
a location was taken out, not that it vanished.

`url` is a location's own HTTP endpoint, used only by a consumer running the HTTP transport rather
than NATS. It is withheld unless asked for with `?include=url`: a NATS consumer cannot act on it,
and this endpoint has no authentication. Core appends the parameter itself when `UsingNATS` is
false. A configured `url` must not end in a slash — consumers append a path to it verbatim, and the
service refuses to start otherwise.

## Verify

```sh
curl -s http://127.0.0.1:5199/locations | jq '.Status, (.Locations | length)'
curl -s http://127.0.0.1:5199/internal/locations | jq '{Status,EnabledCount,TotalConfigured,Producer}'
curl -s http://127.0.0.1:5199/internal/health
journalctl -u action-delay-healthchecks -f
```

Expect `Warming` for the first cycle, then `Healthy`. `Degraded` means something is actually
wrong: a location has been removed, or one that is configured dual-stack has been narrowed to a
single address family by health. A location pinned with `net_type: 1` is running as configured
and does **not** count as degraded.

## What the statuses mean

| Status | `/internal/health` | Meaning |
|---|---|---|
| `Healthy` | 200 | Every location measured and fully reachable |
| `Degraded` | 200 | Measured; something is down or pinned to one family |
| `Warming` | 503 | First cycle has not finished — serving config verbatim |
| `BrokenOpen` | 503 | The fault looks local; serving config verbatim, counters frozen |

`BrokenOpen` means over 80% of locations are failing (49 of 61) or the local NATS connection is
down. It is a safety rail: rather than telling Core the whole fleet is dead, the service serves
the configured roster untouched and freezes its hysteresis counters, so nothing avalanches into
disabled the moment the rail clears. **Investigate this host, not the edge.**

Do not wire systemd restarts to `/internal/health` — restarting while broken open discards the
frozen counters, which is the opposite of what the rail is for.

## Per-host configuration

Only `/opt/action-delay-api-healthchecks-v2/env` differs between machines:

```sh
LOCATION_NAME=PDX           # required; becomes Producer and the Slack username
#SLACK_WEBHOOK_URL=
#SENTRY_DSN=
```

Any config key can be overridden the same way — uppercase it and replace dots with underscores
(`roster.listen_port` → `ROSTER_LISTEN_PORT`). Secrets belong here rather than in `config.yaml`
so the roster file stays byte-identical fleet-wide and diffs cleanly.

## Security

The roster endpoint has **no authentication**. The loopback bind is the entire access control.
Go's `net.Listen` is exclusive, so nothing can widen it behind your back — but if you change
`listen_address` off `127.0.0.1`, you are publishing an unauthenticated endpoint. The service
logs a warning at startup if it detects a non-loopback bind.

The unit runs under `DynamicUser=yes` with no capabilities, a read-only filesystem, and a
`@system-service` syscall filter. It needs only outbound TCP, one loopback port, and its state
file.

## Consuming it

Core polls this with `LocationRoster.Enabled: true` in its appsettings, falling back through
last-good → on-disk cache → its own configured list. Roll it out one machine at a time and watch
the endpoint for a cycle before flipping Core over.
