# REST API

The numbers behind the website, live updates while a run is going on, and the addresses through
which other programs add results. Written in Go: Echo, pgx with sqlc, and `log/slog`.

It replaced the .NET API on all servers on 2026-12-26. Addresses, answers and settings are the same.
The .NET files (`*.cs`, `*.csproj`) stay in this folder for a week, in case something turns up.

## Build and test

```sh
go test -race ./...
CGO_ENABLED=0 GOOS=linux GOARCH=amd64 go build -trimpath -ldflags='-s -w' -o action-delay-api ./cmd/server
sqlc generate    # after a change in sql/
```

## Layout

- `cmd/server`: settings, connections, start and stop.
- `internal/api`: the addresses. `swagger.json` is the documentation at `/swagger`; a test checks
  that it lists exactly the addresses there are.
- `internal/db`: written by sqlc from `sql/`. Core owns the tables (its EF Core migrations), so a
  change there also goes into `sql/schema.sql`.
- `internal/clickhouse`: the queries for the charts, and inserts.
- `internal/live`: live updates at `/v2/live?type=CloudflareDelay` or `?job=worker`, as server-sent
  events. Core publishes them on NATS, and this passes them on. A visitor sends nothing but the
  request, and one who reads too slowly is disconnected, so they can't fill the memory.
- `internal/signalr`: the old way to get them, for pages from before 2.7.0. It can go when
  `adp_api_signalr_visitors` stays at 0.
- `internal/ingest`: results from other programs. Rows go to the local ClickHouse and then to NATS,
  from where the other servers copy them.
- `internal/names`: the known jobs and locations, read again every 30 seconds.
- `internal/roster`: the health of the locations, from the first health check service that answers.
- `internal/telemetry`: logs, errors to Sentry, traces.

## Settings

`appsettings.json`, the same file the .NET API used. New in `Base`:

| Setting | Meaning |
|---|---|
| `LocationRosterURLs` | Health check services, asked in this order. Default: the one on the same server |
| `TracesURL` | Where to send traces (OTLP over HTTP), for example `http://127.0.0.1:4318`. Empty: nowhere |
| `ArrivalsAPIKey` | Key for `/v2/externaljob/Arrivals` only, see below. Empty: nobody can report arrivals |
| `ClickhouseOnlyThroughNATS` | Rows go to NATS JetStream only, and clickhouse-sync inserts them on every server. So they are taken in while ClickHouse is down. Without it they are written to this server's ClickHouse, and with `SendClickhouseResultsToNATS` also published for the others |
| `NATSConnectionURLClickhouse` | NATS server for those rows. Default: `NATSConnectionURL` |

The numbers for Prometheus are only on the address of `Kestrel.Endpoints.HttpPrometheus`. Besides its own,
they hold the newest finished run of every job (`adp_job_*`) and the health of every location
(`adp_location_healthy`).

## Arrivals

Some jobs wait for something to reach a receiver: a message on a queue, or a log line. Core writes an id into the job's row of
the `JobData` table and sends it on its way, and the receiver posts `[{"job": "queue", "id": "...", "receivedAt": 1798413745407, "attempt": 1}]`
to `/v2/externaljob/Arrivals`. Without `receivedAt` (Unix milliseconds), the moment the report gets here counts. Only the id in the row is
taken, and only once.

These reports have to reach the server whose Postgres Core uses. The copies would accept them too, so the load balancer sends
this address, like the other `externaljob` ones, to the US.

## Install

On the server, as root:

1. Copy the program to `/opt/action-delay-api/action-delay-api`. `appsettings.json` is beside it
   and should be readable by root only (mode 600).
2. Copy `deploy/action-delay-api.service` to `/etc/systemd/system/`, then `systemctl daemon-reload`
   and `systemctl restart action-delay-api`.
3. Give the API its own Postgres login instead of the superuser: `deploy/postgres-login.sql`. It can read
   seven tables and write two. **A new table or a new kind of write needs a line there, on every server,**
   or the API answers with errors.
4. `deploy/limits.conf.example` limits what the program can reach: none of the server's other files, and of
   the network only our own servers and Sentry. Fill in the addresses and create the empty folder
   `/opt/action-delay-api/root` first.
5. For traces and numbers, copy `deploy/vector.yaml` and `deploy/install-vector.sh` and run the
   script. `deploy/grafana-dashboard.json` and `../scripts/grafana` show them.

The program tells systemd or Podman when it's ready, which is once it can answer from Postgres. With `-address`
and `-metrics-address` a second copy can run beside the first with the same settings file.

An update is step 1 and a restart. Visitors with live updates reconnect by themselves.

To go back to .NET: `cp /opt/action-delay-api/dotnet.service /etc/systemd/system/action-delay-api.service && systemctl daemon-reload && systemctl restart action-delay-api`.
The .NET API doesn't have `/v1/cache*`, so where nginx sends those here, point them back to the old
program as well.

## Good to know

- Traces and logs hold no visitor addresses. Health checks are neither traced nor counted.
  A visitor who left before the answer counts as status 499.
- The API starts and keeps answering what it can when Postgres, ClickHouse, NATS or the receiver of
  the traces is down.
- `/v1/cache`, `/v1/cache-tag`, `/v1/cache-bunny` and `/v1/purge-text/{job}` are read by the purge
  tests. They come straight from the database, because a stored answer would falsify the results. Core
  writes a text, asks every server until it has it, and only then purges.
