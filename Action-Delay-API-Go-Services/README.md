# Action Delay API Go services

Go replacements for the small .NET services that run beside Core. Each one is a drop-in for the
.NET service of the same name: it runs from the same folder, reads the same configuration file,
and is installed as a second unit so that going back is starting the old one.

| Service | Replaces | State |
|---|---|---|
| `http-request-every-second` | `HttpRequestEverySecond` (.NET 9, own repo) | Live on the main host since 2026-12-12 |
| `pages-banned-domain` | `PagesBannedDomain` (.NET 8, own repo) | Live on the main host since 2026-12-12 |
| `internal-monitoring` | `utils/Action-Delay-Api-Internal-Monitoring` (.NET 10) | Live on the SIN and AMS core hosts since 2026-12-12 |
| `incident-monitoring` | `utils/Action-Delay-Api-Incidient-Monitoring-v2` (.NET) | Live on the main host since 2026-12-12 |
| `clickhouse-sync` | `Action-Delay-API-Clickhouse-Worker` (.NET) | Live on the SIN and AMS core hosts since 2026-12-12, on the main host since 2026-12-29 |
| `bunny-machine-stats` | `utils/Action-Delay-API-Bunny-Machine-Stats` (.NET) | Live (cron) since 2026-12-11 |
| `looking-glass` | nothing; new | Live on the AMS core host since 2026-12-22 |

## Build and test

```sh
make build-linux VERSION=0.1.0   # static linux/amd64 binaries in bin/
make test
make check                       # gofmt, vet, tests with the race detector
```

Every binary logs to standard output (journald under systemd) and takes `-version`.
`ADP_LOG_LEVEL` sets the log level (`debug`, `info`, `warn`, `error`; default `info`).

## Layout

- `cmd/<service>/main.go`: flags, settings, signals. One `run(args) error` each.
- `internal/<service>`: what the service does, with its tests.
- `internal/telemetry`, `internal/buildinfo`: logging, optional Sentry, the version.
- `internal/config`: reads the .NET settings files (comments, trailing commas, any key case).
- `internal/connstr`: reads the .NET connection strings in those files (Npgsql, ClickHouse.Client).
- `internal/chhttp`: queries and JSONEachRow inserts over ClickHouse's HTTP interface. `internal/slack`: webhook posts.
- `internal/chsync`: clickhouse-sync. `internal/bunnystats`: bunny-machine-stats.
- `internal/lookingglass`: looking-glass, with its web pages in `web/`.
- `deploy/`: one systemd unit per service.

## http-request-every-second

Once a second, at `.400` of the second, it sends a `GET` to each of:

- a Cloudflare Worker (logged as `Cloudflare`)
- a Bunny pull zone (logged as `Bunny`)

Nothing reads the responses. The requests are there so that both always have traffic from the
last second: the jobs that look for the most recent logpush or analytics event depend on it.

The URLs are in `targets.json` in the working directory:

```json
{"Targets": [{"Name": "Cloudflare", "URL": "https://…"}, {"Name": "Bunny", "URL": "https://…"}]}
```

Builds from before 2026-12-25 have the URLs built in, so create this file before installing a newer one.

What it keeps from the .NET service:

- The two URLs, the `HttpRequestEverySecond` user agent, the 10 second timeout.
- A round never waits for the one before: a slow target has several requests open at once.
- HTTP/2 over reused connections, replaced every 15 minutes.
- The log line for a finished request, so the log collector's rule that drops lines containing
  `Http Request Done. Status: OK.` on the host still matches:
  `[47.5664] Cloudflare Http Request Done. Status: OK. Time: 165ms`

### Differences from the .NET version

- **One log line per request, not two.** The .NET console logger wrote a header line
  (`info: HttpRequestEverySecond.Worker[0]`) before each message. Lines are now
  `time=… level=INFO msg="[47.5664] Cloudflare Http Request Done. …"`, about half the journal
  volume (the .NET service wrote 14,400 lines an hour).
- **Failures are one line without a stack trace.** `Http Timeout` keeps its text and gains
  `target=` and `ms=`. Every other failure is `Http Request Failed` with the error; the .NET
  texts `We had an HTTP Exception, …` and `Error Fetching` are gone. Both are warnings, as before.
- **Status names are close, not identical.** `OK`, `NotFound`, `BadGateway` and the other common
  ones match. A status Go has no name for is logged as its number (`520`).
- **Missed rounds are skipped.** After a pause (suspended VM, clock jump) the .NET loop sent every
  round it had missed at once. This sends one and logs `Skipped rounds`.
- **Connections are replaced together** every 15 minutes, where .NET aged each connection on its
  own. Requests in flight finish on the old connection.
- **Stopping is quiet.** Requests cut short by SIGTERM are not logged as failures.
- **`appsettings.json` is not read.** It only held .NET log levels. Leave it in place for rollback.
- **The process is called `http-request-every-second`** in the journal, not
  `HttpRequestEverySecond`.

### Install and roll back

The unit is `http-request-every-second-go.service`. It conflicts with the .NET unit, so starting
either one stops the other and the traffic is never doubled.

```sh
# install: the old binary, unit and appsettings.json stay where they are. targets.json must exist.
install -m 755 bin/http-request-every-second /opt/http-request-every-second/
install -m 644 deploy/http-request-every-second-go.service /etc/systemd/system/
systemctl daemon-reload
systemctl disable http-request-every-second
systemctl enable --now http-request-every-second-go

# roll back
systemctl disable http-request-every-second-go
systemctl enable --now http-request-every-second
```

Run on one host only. Today that is the main host.

## pages-banned-domain

The service behind `https://pages.cloudflare.chaika.me` (nginx proxies it to `127.0.0.1:7583`).
`POST /v1/CustomHostnames` with `{"Hostname": "shop.example.com"}` answers whether Cloudflare
refuses that name as a custom hostname. It adds the name to a test zone that has no fallback
origin, reads the name back until Cloudflare lists verification errors, removes it, and returns
the errors. Only the error every name gets in that zone means the name is fine.

It runs from `/opt/pages-banned-domain` and reads the files that are already there:

- `appsettings.json`: `Base.SENTRY_DSN`, `Base.API_Key`, `Base.ZoneId` and
  `Kestrel.Endpoints.Http.Url` (the listen address). The other keys are ignored.
- `Bans.txt`: registrable domains that are never tested, one a line.

What it keeps from the .NET service, checked by sending the same 39 requests to both on the host:

- The path (any case, with or without a trailing slash), and every answer text, byte for byte.
- The order of the checks: empty, unparseable, not under a known public suffix, Cloudflare's own
  suffixes, the built-in ban list, `Bans.txt`.
- Up to 60 reads half a second apart; a read that fails counts as 11 and waits a second.
- Six retries on a network error, a 408 or a 5xx from Cloudflare.
- A refused create answers HTTP 200 with `{"error":{"code":500,…,"type":"Internal_Error"}}`.
- The JSON shape of the 404, 405 and 400 answers.
- The log messages `Parsed TLD: …` and `Tested: …`.

### Differences from the .NET version

- **The test hostname is removed when the caller leaves.** The .NET service deleted it with the
  request's own cancellation token, so if the browser or nginx (60 second limit) gave up first,
  the delete was cancelled too and the hostname stayed in the zone. The delete now has its own
  30 seconds, and a failed delete is logged as a warning with the hostname's ID.
- **The Public Suffix List is built in** (`golang.org/x/net/publicsuffix`). The .NET service
  downloaded it and cached it for a day. A new suffix now needs `go get -u golang.org/x/net` and
  a rebuild.
- **A trailing dot no longer gets past the ban lists.** `cloudflare.com.` was sent to Cloudflare
  by the .NET service (which answered with an API error); it is now treated as `cloudflare.com`.
- **`host:port` without a scheme is accepted** and the port dropped. The .NET service called it
  not a valid hostname.
- **Unparseable input** still answers `Could Not Parse Input: …`, but the detail after the colon
  is Go's wording, and a few inputs (`a..example.com`) now get the "not a valid hostname" answer.
- **Create errors lose a wrapper.** `Server Error: Error with Message='Error with Creating …'`
  is now `Server Error: Error with Creating …`. Network errors no longer include the request URL.
- **Bad requests (HTTP 400)** keep the envelope and `The Hostname field is required.`; other
  messages are Go's, there is one error per answer, and `details` holds only `value` and
  `statusCode`. A wrong content type answers 415 in the same envelope, not ASP.NET's problem JSON.
- **An unexpected failure answers HTTP 500** with `"code":500`. The .NET middleware answered 200.
- **No Swagger UI** (`/swagger` is a 404) **and nothing on `127.0.0.1:9087`**, which only ever
  answered 404.
- **Logs go to the journal only.** `Logs/Log<date>.log` is no longer written.
- **No nightly restart.** The 04:05 root cron job restarted the .NET unit; that half of the line
  was removed when this was installed (the Grafana restart stays). With `Conflicts=` below, the
  old line would have switched back to .NET every night.
- **It stops cleanly.** On SIGTERM a check in progress removes its test hostname first.

### Install and roll back

```sh
install -m 755 bin/pages-banned-domain /opt/pages-banned-domain/
install -m 644 deploy/pages-banned-domain-go.service /etc/systemd/system/
systemctl daemon-reload
systemctl disable pages-banned-domain
systemctl enable --now pages-banned-domain-go
# root crontab: drop "&& sudo systemctl restart pages-banned-domain.service" from the 04:05 line

# roll back
systemctl disable pages-banned-domain-go
systemctl enable --now pages-banned-domain
```

To compare with the .NET service before switching, run the Go binary beside it on another port:
`./pages-banned-domain -listen 127.0.0.1:7584`.

## internal-monitoring

Runs on each core host (SIN and AMS) and watches that host's own
databases. Once a minute it reads the newest job run from Postgres (`"Jobs"."CurrentRunTime"`)
and from ClickHouse (`job_runs.run_time`) and posts to Slack when either is more than two minutes
old. It reads `/opt/action-delay-api-internal-monitoring/appsettings.json`:
`Base.CoreName`, `Base.PostgresConnectionString`, `Base.ClickhouseConnectionString`,
`Base.SLACK_WEBHOOK_URL`. The file's other keys were copied from Core and never read.

Kept: the 60 second pause, the two minute limit, an alert every round while the delay lasts, the
delay messages (`:rotating_light: POSTGRES DELAY DETECTED :rotating_light:` and the line under
it), and the `Run Over: Postgres Sync Latest Data: … minutes ago, Clickhouse …` log line.

### Differences from the .NET version

- **An unreachable database is reported.** The SIN host's journal holds 2,178 `Failed to connect
  to 127.0.0.1:5432` errors from the .NET service; none reached Slack. It now posts
  `:rotating_light: POSTGRES CHECK FAILED :rotating_light:` with the error, every round, as the
  delay alert does. The same for ClickHouse.
- **Each database is checked on its own.** In .NET a Postgres failure skipped the ClickHouse check.
- **ClickHouse with no runs in two days is reported** (`has no job runs at all`). The .NET
  service threw on the empty answer and stayed silent.
- **Jobs that have never run are skipped.** The .NET query sorted NULL run times first, so one
  new job without a run would have posted `Missing jobs?` every minute.
- **Minutes have two decimals** (`2.50 minutes`), not fifteen.
- **`Worker running at` is no longer logged**; one line a round instead of two. Logs go to the
  journal only, `Logs/Log<date>.log` is no longer written.
- **`SENTRY_DSN` is still not used**, as in .NET.
- **Flags:** `-once` (one round, exit code 2 if late or unreadable), `-dry-run` (log instead of
  posting), `-test-slack` (post one test message).

### Install and roll back

Canary on the SIN host, then AMS.

```sh
install -m 755 bin/internal-monitoring /opt/action-delay-api-internal-monitoring/
install -m 644 deploy/action-delay-api-internal-monitoring-go.service /etc/systemd/system/
cd /opt/action-delay-api-internal-monitoring && ./internal-monitoring -once -dry-run
systemctl daemon-reload
systemctl disable action-delay-api-internal-monitoring
systemctl enable --now action-delay-api-internal-monitoring-go

# roll back
systemctl disable action-delay-api-internal-monitoring-go
systemctl enable --now action-delay-api-internal-monitoring
```

## incident-monitoring

Runs on the main host only and owns Core's `"Incident"` table, which the REST API serves at
`/v2/incidents`. Once a minute it evaluates the rules below and keeps at most one active incident
per rule ID: it inserts a row when a rule is violated, updates the row's values while it lasts,
and sets `EndedAt` and `Active = false` when it is over. It reads
`/opt/action-delay-api-incidient-monitoring-v2/appsettings.json`: `Base.PostgresConnectionString`,
`Base.ClickhouseConnectionString`, `Base.SLACK_WEBHOOK_URL` (or `SlackWebhookUrl`), and
optionally `Base.BunnySlackWebhookUrl` for incidents on Bunny jobs.

| Rule ID | Checked for | Violated when |
|---|---|---|
| `<job>_errors` | every `CloudflareDelay` and `BunnyDelay` job except `cert` and `cron` | more than 2 rows in `api_errors` in 2 minutes |
| `<job>_runlength` (`…_clickhouse`) | the same jobs | the 5 minute median run length is above a floor by more than 3 two-day standard deviations. The floor is the larger of 120 s (600 s for `wfp`, `customhostnames`, `bunnyedgescript`, `workeranalytics`) and twice the two-day median |
| `<job>_runlength` (`…_active`) | the same jobs, not `workerlogs` | the same test on the longer of the job's current and previous finished run |
| `workerlogs_runlength` | `workerlogs` | the 5 minute median run length is above 600 s |
| `<job>_errors` | every `GoogleDelay`, `AWSDelay`, `FastlyDelay`, `AzureDelay`, `VercelDelay`, `VultrDelay` and `GoDaddyDelay` job | its last two runs both failed |
| `<job>_runlength` | the same jobs | the latest run, or the one in progress, takes longer than three times the two-day median, and longer than 60 s |
| `cron_table_staleness` | 8 sources in `cron` | a source's newest row is older than 5 minutes |
| `cicd_monitoring_staleness` | `githubactions`, `pages`, `workersbuilds`, `cfcontainers` in `yabs_results` | newest row older than 2 hours |
| `cicd_monitoring_staleness` | `blacksmith` in `yabs_results` | newest row older than 24 hours |

Google, AWS, Fastly, Azure, Vercel, Vultr and GoDaddy jobs run every 2 to 30 minutes, so the rules that look at the last few
minutes don't suit them. They are judged run by run, and an incident stays open until a run
shows it is over: up to half an hour for the slowest job. Replayed over 30 days of Google runs,
their limits open 6 incidents, all Cloud Armor runs of 6 minutes or more.

### What was wrong with the .NET service, and was it useful

The deployed build (2025-09) threw in every round, 279 times a day:
`null value in column "InternalRuleId" of relation "Incident" violates not-null constraint`.
Its CI staleness rule had no internal ID, and the source `workersbuildsfree` has had no data
since 2026-05-08, so each round tried to insert that incident and failed. The exception ended the
round, but the CI rule is the last one, so the job rules before it kept working.

It has been useful for jobs: 2,583 incidents since 2025-05, 95 in December, none left open, and
the API serves them. It has never recorded a stale data source, and it posted nothing to Slack.
Of the last 30 days' incidents, 253 were `workerlogs_runlength`, each exactly two rounds long:
about eight `workerlogs` runs a day are recorded at the job's 9,000 second cap (the log line
never arrived), and one such run tripped the latest-run rule while it was the job's current and
then previous run.

### Differences from the .NET version

- **It no longer fails each round.** Every rule has an internal ID, and a failed save is logged
  and does not stop the other rules.
- **`workersbuildsfree` is not watched.** **`blacksmith` is,** with a 24 hour limit.
- **`workerlogs` has its own rule** (see the table), so a single run at the cap is not an
  incident. Change `fixedMedianLimits` in `internal/incidentmon/rules.go` to tune it.
- **Slack posts are on.** An incident posts `INCIDENT DETECTED` when it opens and `INCIDENT
  RESOLVED` when it closes, to the webhook already in the file. The deployed .NET build posted
  nothing.
- **Staleness incidents can now happen**, for cron sources too. In .NET a source with no rows
  threw instead of counting as stale. Their `Target` is the source (`pages`), where the .NET
  source would have written the table name (`yabs_results`). Their value is the newest row's time
  as `2026-12-11 22:30:00`, or `Never` if there is none in 7 days.
- **ClickHouse or Postgres being down changes nothing in the table.** Rules that cannot be read
  are skipped for the round and their incidents stay as they are.
- **Five ClickHouse queries a round instead of about 110.** One query per kind covers all jobs.
  The .NET cache for the two-day baseline never returned a value (its expiry test was inverted),
  so every round read it fresh; this does too, in one query.
- **A closing incident keeps its last values** when its rule has no reading. .NET wrote NULL,
  which the table refuses.
- **One summary line a round** (`Round over rules=69 violated=0 …`) plus a line when an incident
  opens or closes, where .NET wrote a line per rule (about 30 MB of log a day). Logs go to the
  journal only. The 854 MB in `Logs/` is no longer added to and can be deleted.
- **`SENTRY_DSN` is still not used**, as in .NET.
- **Flags:** `-once`, `-dry-run` (log what would be written and posted, do neither).

### Install and roll back

```sh
install -m 755 bin/incident-monitoring /opt/action-delay-api-incidient-monitoring-v2/
install -m 644 deploy/action-delay-api-incident-monitoring-v2-go.service /etc/systemd/system/
cd /opt/action-delay-api-incidient-monitoring-v2 && ./incident-monitoring -once -dry-run
systemctl daemon-reload
systemctl disable action-delay-api-incident-monitoring-v2
systemctl enable --now action-delay-api-incident-monitoring-v2-go

# roll back
systemctl disable action-delay-api-incident-monitoring-v2-go
systemctl enable --now action-delay-api-incident-monitoring-v2
```

Run on one host only: two copies would open and close each other's incidents.

## clickhouse-sync

Runs on every core host and is the only thing that writes to ClickHouse there. The runners are
`PDX` (the main host), `AMS` and `SIN`. Core and the REST API publish every row on the
NATS subject `clickhouse.<table>` of the NATS server next to them, compressed with zstd, as
`{"TableName": "job_runs", "Data": {"job_name": "dns", "run_time": "2026-12-12T01:41:05.89Z", …}}`.
For each NATS server, and each table in `TablesToSync`, this service keeps a pull open on the durable consumer
`clickhouse-<table>-<RunnerName>` on stream `clickhouse_<table>`. When a row arrives it gathers
the rows that follow within five seconds, or until there are 5,000, inserts them into the local table
in one statement, and only then acknowledges them.

While ClickHouse is down the rows wait in the stream, up to 20 million a table: about two days of performance
results, longer for the rest.

It reads `/opt/action-delay-api-clickhouse-sync/appsettings.json`: `Base.RunnerName`,
`Base.NATSConnectionURLs` (every server to read from), `Base.ClickhouseConnectionString`, `Base.TablesToSync`,
`Base.SENTRY_DSN`, `Base.OnlyStreamOnlyRows`.

**Rows are inserted once.** Core and the API run with `ClickhouseOnlyThroughNATS`: they write nowhere else, and mark their
rows with the header `Stream-Only`. Without that setting they also write to the main host's ClickHouse themselves.
The main host has `OnlyStreamOnlyRows`, so it skips rows without the mark, and a program can be switched to either way,
or back to an older version, without a missing or double row. The other hosts take every row.

A row can still come twice, and is left out in two ways (since 0.11.0):

- **NATS delivers it again, or its sender posted it again.** The service remembers the ids (`Nats-Msg-Id`) of the last
  25,000 to 50,000 rows of each table, from all NATS servers together, and acknowledges a known one without inserting it
  (`clickhouse_sync_repeats_total`). NATS itself refuses an id it had in the last two minutes.
- **ClickHouse went away in the middle of an insert**, so nobody knows whether the rows went in. The service sends the same
  batch again with the same `insert_deduplication_token` until it gets an answer. ClickHouse only remembers tokens on
  tables with `non_replicated_deduplication_window`, which is off by default. All synced tables have it at 100 inserts since
  2026-12-29. A new table needs it, **and so does the table every materialized view fills** (`.inner_id…`, or the one after
  `TO`): on the main table alone, a repeat is left out there but counted twice in the views.
  `ALTER TABLE … MODIFY SETTING non_replicated_deduplication_window = 100` needs no restart.

**Repairs by hand:** ClickHouse now also leaves out an insert without a token whose rows equal one of the last 100 inserts, even
if they have been deleted since, and reports no error. Add `deduplicate_insert = 'disable'` to such an insert.

In a trial that lost 67 of ClickHouse's answers and killed it twice, no row was double with the setting; without it 5 to 42 %
were, depending on the table.

Kept from the .NET service: the stream, subject and consumer names, so it continues from the
same position; acknowledging after the insert; the log line
`Handled 3 messages for clickhouse_job_runs, in 29ms. Ack pending: 0, NumRedelivered: 0, num
pending: 0`, which the log collector drops when the three numbers are zero.

How it was checked: 24 messages were read from the live streams (a stream lookup, no consumer)
and parsed by the live ClickHouse the way this service inserts them; 23 came out identical to the
row the .NET service had stored, and the 24th led to the rounding below. Then, with SIN
on Go and AMS still on .NET, row counts and checksums of all columns were compared per table
for the same time windows.

### Differences from the .NET version

- **ClickHouse converts the values, not the client.** Rows are sent as `JSONEachRow` with
  `date_time_input_format=best_effort`. The .NET service converted each value itself and sent a
  binary block. Stored rows are the same, with these exceptions:
  - A text value that happens to be an ISO date, going into a String column, is stored as sent.
    The .NET service turned it into a date first and stored `12/12/2026 01:41:05`. No such value
    was seen.
  - A number with a fraction going into an integer column is rounded here, halves to the even
    number, as .NET did (`yabs_results.freq` arrives as `2549.998` and is stored as `2550`).
    ClickHouse on its own refuses such a row.
- **A pull stays open** (since 0.8.0). The .NET service, and this one up to 0.7.0, asked NATS for
  500 rows each time, so every batch cost a round trip before it. Now rows arrive as Core publishes
  them, and an insert goes out five seconds after its first row, or at once when there are 5,000 (500 up to 0.10.0). From
  0.8.0 to 0.9.0 that was 250 ms, which made twice as many inserts, and each one makes ClickHouse
  write a piece in the table and in every table prepared from it.
- **Rows that waited too long are not inserted from the buffer.** Up to 5,000 rows can be waiting
  here while a batch is inserted. If a batch fails, or takes more than 10 seconds, the waiting
  rows are dropped unacknowledged and NATS delivers them again after the consumer's ack wait
  (20 or 30 seconds).
- **A stop waits for the insert in hand** (since 0.10.0), and inserts are not ClickHouse's async ones. When an insert is cut
  off, or ClickHouse is stopped while it holds an async one, the rows go in without an answer, are delivered again and
  stored twice. In a trial with six restarts of ClickHouse that was 2,516 rows, and none without async inserts.
- **A negative number for an unsigned column wraps around**, as Core's own writes did: `colo_id` is -1 without a data center,
  and the main host's column is a `UInt32`.
- **The consumer's state is read every 15 seconds**, beside the loop, instead of before every
  fetch. `Ack pending`, `NumRedelivered` and `num pending` in a log line can be that old.
- **One insert per fetch.** The .NET service made one insert per distinct set of columns in the
  fetch. Rows with different columns now go in together; a column a row leaves out gets its
  default, as before.
- **One bad row no longer blocks its neighbours.** If ClickHouse refuses an insert, each half is
  tried on its own, and so on, and only the refused rows stay in the stream (logged with the row). In .NET
  the whole group failed and was delivered again together. When ClickHouse is down or overloaded
  the batch is not split.
- **A message that cannot be read stays in the stream** and the rest of the fetch is inserted.
  In .NET it abandoned the whole fetch.
- **Streams and consumers are never changed.** The .NET service sent its stream and consumer
  settings on every start (create or update). This looks them up and creates one only if it is
  missing. The live consumers differ: an ack wait of 20 seconds on AMS (as the .NET source
  says) and 30 on SIN. Both stay as they are; a new consumer is created with 30.
- **One NATS connection** a server for all tables instead of one per table.
- **A key that is not a column** is still an error, and the row stays in the stream until the
  table has the column. The error now comes from ClickHouse.
- **Sentry gets warnings too** (lost acks, NATS disconnects), not only errors.
- **Logs go to the journal only.** `Logs/Log<date>.log` is no longer written.
- **`-check`** looks up every stream, consumer and table and prints their state, without reading
  a message or creating anything.

### Metrics, dashboard and alerts

Started with `-metrics :9469` (as the unit does), the service serves Prometheus metrics at
`/metrics`. The port must not be reachable from the internet.
If the port cannot be used the service logs that and syncs without metrics.

| Metric | Meaning |
|---|---|
| `clickhouse_sync_rows_total{table}` | rows inserted and acknowledged |
| `clickhouse_sync_batches_total{table}` | fetches that inserted rows |
| `clickhouse_sync_errors_total{table,kind}` | failures: `fetch`, `insert`, `row`, `decode`, `columns`, `ack`, `state` |
| `clickhouse_sync_insert_duration_seconds{table}` | histogram: ClickHouse accepting one batch |
| `clickhouse_sync_row_delay_seconds{table}` | histogram, one value a batch: from Core publishing the batch's oldest row to it being in ClickHouse |
| `clickhouse_sync_last_fetch_timestamp_seconds{table}` | last answer from NATS, with or without rows; it stops moving when a worker stops |
| `clickhouse_sync_last_insert_timestamp_seconds{table}` | last insert |
| `clickhouse_sync_consumer_pending`, `_ack_pending`, `_redelivered` `{table}` | the consumer as NATS reports it |
| `clickhouse_sync_nats_connected`, `clickhouse_sync_nats_reconnects_total` | the NATS connection |
| `clickhouse_sync_build_info{version,goversion}` | what is running |

Every series also has `runner` (`PDX`, `AMS`, `SIN`), and all but the last `nats`, the server the rows come from. Go's and the process's own metrics (memory, CPU,
goroutines) are included. The oldest row of a batch normally waits five seconds plus the trip from NATS.

On the main host:

- VictoriaMetrics scrapes all three hosts: job `clickhouse-sync` in
  `/opt/victoriametrics/config/prometheus.yml`.
- Grafana dashboard "ClickHouse Sync" (`/d/clickhouse-sync`, folder "Action Delay services"). It
  is a file: `deploy/grafana/clickhouse-sync.json`, written by
  `deploy/grafana/make-clickhouse-sync-dashboard.py` and installed in
  `/var/lib/grafana/dashboards-action-delay-services/`; Grafana picks up a changed file within a
  minute. The provider is `deploy/grafana/provisioning-dashboards.yaml`.
- Alerts: `deploy/victoriametrics/alerts-action-delay-services.yml`, installed in
  `/opt/victoriametrics/rules/`. `alerts-clickhouse-storing.yml` belongs to the monitoring outside the core hosts: it watches
  the inserts ClickHouse itself counts, so it also works when the main host is down. `alerts-provider-limits.yml` belongs there too.

### Install and roll back

Canary on the SIN host, then AMS, then the main host. Both units use the same consumers, so
switching in either direction loses nothing; rows in flight at the moment of the switch can be
inserted twice, as on any restart of the .NET service.

```sh
install -m 755 bin/clickhouse-sync /opt/action-delay-api-clickhouse-sync/
install -m 644 deploy/action-delay-api-clickhouse-sync-go.service /etc/systemd/system/
cd /opt/action-delay-api-clickhouse-sync && ./clickhouse-sync -check
systemctl daemon-reload
systemctl disable action-delay-api-clickhouse-sync
systemctl enable --now action-delay-api-clickhouse-sync-go

# roll back
systemctl disable action-delay-api-clickhouse-sync-go
systemctl enable --now action-delay-api-clickhouse-sync
```

## bunny-machine-stats

Run by root's cron at 05:00 and 20:00 from `/opt/scripts/bunny-machine-stats/`. It
downloads Bunny's four public server lists (about 960 distinct addresses), asks every server for
`https://whereami.bunny.chaika.me/cache` (20 at a time, 10 seconds each, any certificate), reads
the region and server from the `colo` and `metal` headers or from `Server: BunnyCDN-DE1-1047`,
looks up each address's network at ipinfo.io, and posts
`[{"provider": "Datacamp Limited (AS60068)", "region": "DE"}, …]` to
`bunny-vector-log-ingest.workers.chaika.me/update-provider-names`, which stores it as each
region's provider. Only working IPv4 servers count; a region with several providers lists them
with the one hosting most servers first.

It reads `Config.json` in the working directory: `IPInfoApiKey`, `UpdateProviderNameApiKey`.
A run takes about 45 seconds.

### Differences from the .NET version

- **Nothing is sent when no server answered.** The .NET tool posted an empty list. The run now
  ends with an error instead.
- **The exit code says whether it worked**: not 0 when nothing could be sent or the worker
  refused the update. The .NET tool always ended with 0.
- **A network that has a number but no name** is reported as its number (`AS212238`). The .NET
  tool put the number in the *region* instead, by mistake, so that server's region was lost.
- **Servers with no region are left out** of what is sent. They matched no row in the worker.
- **Ties between providers** in a region are ordered by name. In .NET the order was whichever
  server answered first.
- **Less output.** One line per server that fails or looks wrong (`Flagged`), the per-provider
  summary and the totals. The per-server response dump is at debug level (`ADP_LOG_LEVEL=debug`).
- **The ipinfo token is never logged.** .NET error messages could include the request URL.
- **Output goes to the journal** (`journalctl -t bunny-machine-stats`); cron discarded it before.
- **`-dry-run`** does everything but send.

### Install and roll back

```sh
install -m 755 bin/bunny-machine-stats /opt/scripts/bunny-machine-stats/
cd /opt/scripts/bunny-machine-stats && ./bunny-machine-stats -dry-run
# crontab line:
# 0 5,20 * * * cd "/opt/scripts/bunny-machine-stats/" && ./bunny-machine-stats 2>&1 | systemd-cat -t bunny-machine-stats

# roll back: put the old line back
# 0 5,20 * * * cd "/opt/scripts/bunny-machine-stats/" && /opt/scripts/bunny-machine-stats/Action-Delay-API-Bunny-Machine-Stats
```

## looking-glass

The public probe site, `https://probe.chaika.me`: anyone can run an HTTP, DNS or ping check from our
locations, on the site, with the API (`/api` documents it) or with GraphQL. It replaces nothing.

It runs on the AMS core host only, listens on `127.0.0.1:7590` behind the Cloudflare Tunnel there, and
keeps everything in memory: a restart forgets results and limits. It never contacts a target itself.
Each check is a NATS request to a location's worker with `Public: true`, which makes the worker apply
its fixed rules (`Action-Delay-API-Worker/services/public.go`).

### What keeps it from being abused

In the worker, whatever this service sends: public addresses only, checked on the address it connects
to; never its own; ports 80 and 443; `GET` and `HEAD`; one try; 10 seconds; the body read stops at
2 MB and is never returned; 4 at once.

Here, as constants in `internal/lookingglass/limits.go` (the about page shows the same ones):

- One client (an IPv4 address or IPv6 /56): 15 runs a minute, 3 at once, 3,000 locations an
  hour (over 40 runs from everywhere, which is the default).
- One target (registrable domain, IPv4 address or IPv6 /64), counting everyone: 20 runs a minute.
- Everything together: 20 location checks a second. Runs queue for up to 15 seconds, then get `busy`.
- One location: 5 GB of responses a day, also of bodies that break off, then it is left out until midnight UTC.
- The same request within 10 seconds gets the earlier result.

At worst, with any number of clients and domains aimed at one server, that is 20 requests a second.
The bodies are 40 MB a second as read, and up to about 60 MB a second on the wire: about 1 MB more can
be in flight when a worker closes the connection. The daily limit is charged for that too.

Every minute each worker is asked to ping nothing. One with the rules refuses and repeats `Public`.
An older worker ignores the flag, so it is not used, and a worker that answers a real check without
`Public` is dropped at once.

The visitor's address is `CF-Connecting-IP`, believed only from this host, where `cloudflared` is what
connects. Do not put a proxy in front that lets visitors set that header themselves.

The site has been public since 2026-12-22. This service limits only checks; plain requests are limited by a
Cloudflare rate limiting rule on the zone, 300 a minute for one address. To make it private again, put a
Cloudflare Access application on `probe.chaika.me`, and turn on "Protect with Access" for the tunnel's route
so that there is no way around it.

### For programs

`agents.go` serves what AI agents look for, all of it describing something that works: `/llms.txt`,
`/openapi.json`, the catalogs, skill and cards under `/.well-known/`, a search, and `robots.txt`. `mcp.go` is an
MCP server at `/mcp` and `a2a.go` an A2A 1.0 agent at `/a2a`; both use the same rules and limits as the API.
`Accept: text/markdown` gets a short table instead of JSON, also from a result's link. `app.js` offers the page's
checks to an agent in the browser (WebMCP). Cloudflare turns `/about` and `/api` into Markdown by itself.
There is no sign-in, so there is no OAuth metadata and `/.well-known/oauth-protected-resource` must stay a 404.
DNS has `_index`, `_mcp` and `_a2a` SVCB records under `_agents.probe.chaika.me`.
Check it with `curl https://isitagentready.com/api/scan -H 'Content-Type: application/json' -d '{"url":"https://probe.chaika.me"}'`.

### Settings

`looking-glass.json` in the working directory; `deploy/looking-glass.example.json` explains each one.
To turn checks off, set `Enabled` to `false` and restart. To block a site, add it to `BlockedDomains`
or `BlockedTargets` and restart.

`-metrics :9482` serves Prometheus metrics (`looking_glass_*`): runs, refusals by reason, checks by
location and outcome, bytes, and locations available. VictoriaMetrics on the monitoring host scrapes them
(job `looking-glass`) and `/health` through the public host name (job `looking-glass-site`). Alerts: `deploy/victoriametrics/alerts-looking-glass.yml`, installed in
`/opt/victoriametrics/rules/` there; `alerts-looking-glass-test.yml` tests them with `vmalert-tool unittest`. Every run is logged with its client and target.

### Install

The workers need 2.4.0-go or later first; without it every location is left out.

```sh
make build-linux VERSION=0.1.0
# on the host, as /opt/looking-glass: bin/looking-glass, and looking-glass.json from the example
# in looking-glass.json, BlockedTargets is every host's own public address; add new hosts to it
cp deploy/looking-glass.service /etc/systemd/system/ && systemctl enable --now looking-glass
curl -s 127.0.0.1:7590/v1/locations   # "available" should be true
# then the tunnel: a public hostname probe.chaika.me to http://127.0.0.1:7590
```

The tunnel is configured in the Cloudflare dashboard. To take the site down, set
`Enabled` to `false` and restart, or delete the hostname from the tunnel.
