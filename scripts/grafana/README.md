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

Two more are next to what they show: `Action-Delay-API/deploy/grafana-dashboard.json` (REST API) and `scripts/postgres-replication/grafana-dashboard.json` (Postgres copies).

To install or change one, put the file into a folder that Grafana reads dashboards from. It is picked up within a minute.

## Data sources

The files name them by these IDs:

| ID | Type | What |
| --- | --- | --- |
| `JiVXmw9nz` | Prometheus | VictoriaMetrics |
| `fleet-victorialogs` | VictoriaLogs | Logs of all servers |
| `action-delay-api-traces` | Jaeger | VictoriaTraces, `/select/jaeger` |
| `action-delay-api-spans` | VictoriaLogs | VictoriaTraces again, without a path. It answers LogsQL, which is what the tables of the trace dashboards use |

The state of the jobs and locations (`adp_job_*`, `adp_location_healthy`) comes from the REST API's own numbers.

## Users that can only read

The Grafanas next to the databases, on the US and NL servers, run whatever SQL a dashboard holds, so they sign in with users of their
own. ClickHouse, see also
[adp-proxy](../../Action-Delay-API-ClickHouse-Proxy/README.md#sql-for-grafana):

```sql
CREATE USER grafana IDENTIFIED WITH sha256_password BY '<password>' HOST LOCAL SETTINGS readonly = 2;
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
