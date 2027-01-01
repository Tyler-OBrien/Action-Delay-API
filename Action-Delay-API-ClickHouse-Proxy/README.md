# adp-proxy

A small Go service in front of ClickHouse. The run history has billions of rows, so a chart over a month can't read
them all. adp-proxy picks how wide each point should be for the range asked, and reads it from the smallest table that
gives the right answer.

It has two sides on one port, `127.0.0.1:8124`:

| Side | Path | Who uses it | ClickHouse login |
|---|---|---|---|
| **GraphQL** | `/api/internal/graphql` | the website (comparisons, routing, job and test pages) | the proxy's own, which can only read |
| **SQL** | everything else | Grafana on the same server | Grafana's own, passed on as it came |

Only the GraphQL path may be reachable from outside. The SQL side forwards whatever it is sent.

## How a question gets its table

Runs are kept one row each in the raw tables, and summarised in two prepared tables per kind of data: one row per half hour
(`m30`) and one per 12 hours (`h12`). Those store the pieces of a median rather than the median itself, so several rows can be
merged into the real median of a longer stretch.

1. The range is divided by each width in `intervalLadder`, from 1 minute upwards. The first that gives no more than
   `maxPoints` points wins.
2. The ladder also names the table for that width: raw rows below 30 minutes, then `m30`, then `h12` from one day per point.
3. A question the prepared tables can't answer correctly stays on the raw table, with the same width. Failed runs and
   `error_hash` are examples.

A day with 50 points gives half-hour points from `m30`. 90 days with 500 points gives 6-hour points.

## GraphQL

Read-only and without a login. The fields come from `config.yaml`: every family there becomes one.

```sh
curl https://delay.cloudflare.chaika.me/api/internal/graphql -H 'content-type: application/json' -d '{"query":
"{ workersDelay(from:\"2026-12-27T00:00:00Z\", to:\"2026-12-28T00:00:00Z\", maxPoints:4, jobName:[\"worker\",\"dns\"]) { tier intervalMinutes points { time jobName medianRunLength p90RunLength } } }"}'
```

- `from` and `to` are required. `to` is included.
- Dimensions (`jobName`, `locationName`, …) are both filters and columns. **A dimension you select splits the result by it. One
  you only filter on is merged**, which is how to get one median for a whole region.
- Metrics are named operation + metric: `medianRunLength`, `p90ResponseLatency`, `maxFreq`.
- `intervalMinutes` says how wide a point is, `table` which table answered, and `tier` which kind of table that width belongs to.
- `table(name: "cron", …)` returns plain rows of the few tables listed under `genericTables`.

Limits, all in `config.yaml`: 10 fields per request, 400 days, 5,000 points per series, 50,000 rows, 30 seconds, 64 KB of
query. They are what keeps a public address without a login affordable, so think twice before raising one.

Each question has its own limits, 5 seconds and 100 MB, and waits for no other. 99 of 100 need less than 80 MB. Only the few that need
more share something, so that many large charts at once can't use up ClickHouse's memory: ClickHouse ends such a question, usually
within 0.1 s, and then it runs again as a large one, 2 at once, with the limits of this service's login. In the same way, only answers
over 1 MB count towards `maxHeldBytes`, and only query texts over 8 KB wait to be checked. If ClickHouse has no memory left all the
same, small ones wait in that line too, and are asked again until their 30 seconds are over. This is for GraphQL, not for Grafana's SQL.
The log has `wait_ms` and `memory_bytes` for each question.

## SQL for Grafana

Point Grafana's ClickHouse data source at `127.0.0.1:8124` (HTTP) instead of ClickHouse, with the login `grafana` from
`scripts/clickhouse/logins.sql`, which can only read.

Dashboards need no changes: a `SELECT` that groups one of the known tables by time gets the right width and table, and
anything else is forwarded untouched.

- A question that wasn't rewritten fails if it would return more than `passthroughRowLimit` rows (50,000), so that one panel
  can't pull a whole table.
- A comment in the SQL overrides the choice: `/* adp:max_points=1000 */` or `/* adp:tier=raw */` (`raw`, `m30`, `h12`).
- The answer's headers say what happened: `X-Adp-Rewritten`, `X-Adp-Outcome`, `X-Adp-Tier`, `X-Adp-Interval-Min`.
- SQL sent without a login is refused, as long as ClickHouse's `default` user has a password. The proxy never lends its own.

## Settings

`config.yaml` is what the servers run, and holds no secrets. A misspelled setting stops the start instead of being ignored.
Secrets are environment variables, see [`deploy/adp-proxy.env.example`](deploy/adp-proxy.env.example).

**To add a table**, add a family:

```yaml
- name: perf                       # the GraphQL field
  raw: { table: job_runs_perf, timeCol: run_time, deployedFilter: Success }
  quantileFunction: quantilesBFloat16   # what the prepared tables' percentiles were made with, without it quantiles
  tiers:                           # leave out if there are no prepared tables
    m30: { table: job_runs_perf_30m, timeCol: average_time, granularityMin: 30 }
    h12: { table: job_runs_perf_12h, timeCol: average_time, granularityMin: 720 }
  metrics:
    average_response_latency:
      raw: average_response_latency
      quantile: quan_average_response_latency   # and min, max, avg
  dimensions: [job_name]
```

- A small table needs no prepared ones. With `m30: {}` and `h12: {}` its rows are counted at the same widths as the others'.
- `deployedFilter` is the `run_status` the prepared tables were built with. Empty means all rows.
- A dimension that is missing from a prepared table's `ORDER BY` belongs in `rawOnlyDimensions` too. ClickHouse merges such rows
  together, and the answer would look fine but be wrong.
- `graphqlOnly: true` is for a second view of a table that another family already has.

The website has its own list of what it may ask, `src/lib/compare/catalog.ts`, which needs the same addition. The tables are
defined in `Action-Delay-API-Core/Models/Database/Clickhouse/`.

## Logs and traces

Each question is one line of JSON in the journal: what was asked, the table that answered, the width of a point, the rows read and
the time it took. SQL isn't logged unless ClickHouse refuses a GraphQL question.

With `OTEL_TRACES_EXPORTER` and `OTEL_EXPORTER_OTLP_ENDPOINT` set, every request also becomes a trace, with its SQL. The
`trace_id` in a log line leads to it. The traces use the same names as the REST API's, so the dashboards `adp-traces` and
`adp-trace` in [`scripts/grafana`](../scripts/grafana) show both. SQL that isn't about one of our tables is left out of traces,
since it could hold a password.

## Develop

Needs Go, and Docker for the last kind of test.

```sh
make run        # against a ClickHouse on localhost:8123, with CH_PASSWORD set
make check      # format, vet, lint, tests with the race detector
make test-e2e   # against a real ClickHouse in Docker, with the logins from scripts/clickhouse/logins.sql
make golden     # write the expected SQL again after a change to the rewriter, then read the diff
```

`internal/rewrite` picks the table and rewrites SQL, `internal/gql` is the GraphQL side, `internal/proxy` talks to ClickHouse, and
`internal/obs` does logs, traces and Sentry. The examples in `internal/rewrite/testdata/queries` show each kind of rewrite
as SQL in and SQL out.

## Install

Everything is in `/opt/adp-proxy`, and runs beside ClickHouse.

```sh
make build-linux
ssh server mkdir -p /opt/adp-proxy
scp bin/adp-proxy config.yaml server:/opt/adp-proxy/
scp deploy/adp-proxy.service server:/etc/systemd/system/
scp ../scripts/clickhouse/logins.sql server:/root/
```

Then on the server, once, as root. This makes the login that can only read, with a new password that isn't shown:

```sh
umask 077
P=$(openssl rand -hex 24)
echo "CH_PASSWORD=$P" > /opt/adp-proxy/adp-proxy.env
sed -n "/adp_proxy/,/GRANT/p" /root/logins.sql | sed "s/<adp_proxy>/$P/" | clickhouse-client --multiquery
systemctl daemon-reload && systemctl enable --now adp-proxy
```

nginx passes on the one public path:

```nginx
location = /api/internal/graphql {
    limit_except POST { deny all; }
    client_max_body_size 128k;
    proxy_pass http://127.0.0.1:8124/api/internal/graphql;
}
```

**Check it:**

```sh
curl 127.0.0.1:8124/readyz                 # "ready": it can sign in to ClickHouse
curl -i 127.0.0.1:8124/ -d 'SELECT 1'      # must be refused: no login
journalctl -u adp-proxy -n 20
```

**Update:** keep the old file, copy the new one beside it, and swap them. A running program can't be overwritten.

```sh
scp bin/adp-proxy server:/opt/adp-proxy/adp-proxy.new
ssh server 'cd /opt/adp-proxy && cp -p adp-proxy adp-proxy.old && mv adp-proxy.new adp-proxy && systemctl restart adp-proxy'
```

**Go back:** `mv adp-proxy.old adp-proxy` and restart. Nothing is stored here, so there is nothing else to undo.
