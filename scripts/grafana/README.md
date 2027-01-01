# Grafana dashboards

| File | Shows |
| --- | --- |
| `adp-status.json` | Is everything working? Start here |
| `adp-jobs.json` | Which jobs run, fail or have stopped, and what they measure |
| `adp-traces.json` | Where the REST API and the ClickHouse proxy spend their time: slow and failed requests, database steps |
| `adp-trace.json` | One request, step by step. Opened from `adp-traces` |
| `adp-clickhouse.json` | ClickHouse on the three servers |
| `adp-servers.json` | Processor, memory, disk and network of the three servers |
| `adp-probe-site.json` | The public probe site |
| `adp-victoriatraces.json` | The storage of the traces |
| `adp-workers.json` | The workers at the locations: failed requests, tries, and how much they ask of each provider |

These show what the tests measured. They ask ClickHouse and Postgres, so they belong in the Grafana next to the databases:

| File | Shows |
| --- | --- |
| `adp-providers.json` | How long the same change takes at each provider |
| `adp-performance.json` | Response times of the tests that ask every provider for the same thing |
| `adp-places.json` | Every location: map, delays, response times, failed checks |
| `adp-routing.json` | Which Cloudflare data center answers each location, by plan |
| `adp-failures.json` | What failed, where and why |
| `adp-ai.json` | Workers AI models: speed and failures |

`make-results-dashboards.py` writes these six and `adp-workers.json`: change them there. A new test needs a line in `CHANGES` or `TESTS`.

Three more are next to what they show: `Action-Delay-API/deploy/grafana-dashboard.json` (REST API), `scripts/postgres-replication/grafana-dashboard.json` (Postgres copies)
and `Action-Delay-API-Go-Services/deploy/grafana/clickhouse-sync.json` (how the results get into ClickHouse; in the Grafana on the main server, which has its numbers).

To install or change one, put the file into a folder that Grafana reads dashboards from. It is picked up within a minute.

## Data sources

The files name them by these IDs:

| ID | Type | What |
| --- | --- | --- |
| `JiVXmw9nz` | Prometheus | VictoriaMetrics |
| `fleet-victorialogs` | VictoriaLogs | Logs of all servers |
| `action-delay-api-traces` | Jaeger | VictoriaTraces, `/select/jaeger` |
| `action-delay-api-spans` | VictoriaLogs | VictoriaTraces again, without a path. It answers LogsQL, which is what the tables of the trace dashboards use |
| `f8f52a14-0fa5-4e49-952b-63417c42efdb` | ClickHouse | adp-proxy, which passes the questions on to ClickHouse |
| `e121bbc6-c81f-495f-9161-39fb0740238e` | PostgreSQL | Names of the locations and data centers |

The state of the jobs and locations (`adp_job_*`, `adp_location_healthy`) comes from the REST API's own numbers.

## Users that can only read

The Grafanas next to the databases, on the US and NL servers, run whatever SQL a dashboard holds, so they sign in with users of their
own. ClickHouse, see also
[adp-proxy](../../Action-Delay-API-ClickHouse-Proxy/README.md#sql-for-grafana):

```sql
CREATE USER grafana IDENTIFIED WITH sha256_password BY '<password>' HOST LOCAL SETTINGS readonly = 2, max_memory_usage = 1500000000;
GRANT SELECT ON default.* TO grafana;
```

Postgres. Users aren't copied between the servers, so this is needed on each server with a Grafana. The last line covers tables that
Core's migrations add later:

```sql
CREATE ROLE grafana LOGIN PASSWORD '<password>';
ALTER ROLE grafana SET default_transaction_read_only = on;
GRANT USAGE ON SCHEMA public TO grafana;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO grafana;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT SELECT ON TABLES TO grafana;
```

There, both data sources come from files in `/etc/grafana/provisioning/datasources`. Change them there: what is changed
in Grafana itself is overwritten at its next restart.
