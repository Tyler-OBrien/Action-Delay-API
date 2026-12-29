#!/usr/bin/env python3
"""Writes grafana/clickhouse-sync.json, the Grafana dashboard for clickhouse-sync's metrics.

Edit the panels here and run it again, so that the queries stay in one readable place.
The datasource is looked up by name ("prometheus", which points at VictoriaMetrics)."""
import json, os

DS = {"type": "prometheus", "uid": "${datasource}"}
SEL = 'runner=~"$runner"'
TSEL = SEL + ',table=~"$table"'
# One fixed color per host, wherever it appears. Status colors are kept for the status tiles.
RUNNER_COLORS = {"AMS": "#5794F2", "SIN": "#E0752D", "PDX": "#B877D9"}
OK, WARN, BAD = "green", "#E0B400", "red"

panels, next_id, y = [], [1], [0]

def runner_overrides():
    return [{"matcher": {"id": "byRegexp", "options": "^%s( .*)?$" % name},
             "properties": [{"id": "color", "value": {"mode": "fixed", "fixedColor": color}}]} for name, color in RUNNER_COLORS.items()]

def add(panel, w, h, x):
    panel.update(id=next_id[0], datasource=DS, gridPos={"x": x, "y": y[0], "w": w, "h": h})
    next_id[0] += 1
    panels.append(panel)

def row(title):
    add({"type": "row", "title": title, "collapsed": False}, 24, 1, 0)
    y[0] += 1

def target(expr, legend, instant=False, fmt=None, ref="A"):
    t = {"datasource": DS, "expr": expr, "legendFormat": legend, "refId": ref, "editorMode": "code", "range": not instant, "instant": instant}
    if fmt: t["format"] = fmt
    return t

def stat(title, description, expr, unit, steps, x, w=4, decimals=None, text=False):
    defaults = {"unit": unit, "color": {"mode": "thresholds"}, "thresholds": {"mode": "absolute", "steps": [{"color": c, "value": v} for c, v in steps]}, "noValue": "no data"}
    if decimals is not None: defaults["decimals"] = decimals
    add({"type": "stat", "title": title, "description": description, "targets": [target(expr, "{{runner}}", instant=True)],
         "fieldConfig": {"defaults": defaults, "overrides": []},
         "options": {"reduceOptions": {"calcs": ["lastNotNull"], "fields": "", "values": False}, "colorMode": "none" if text else "value",
                     "graphMode": "none", "textMode": "name" if text else "value_and_name", "orientation": "horizontal", "justifyMode": "auto", "wideLayout": True}}, w, 5, x)

def series(title, description, targets, unit, x, w=12, h=8, by_runner=True, stacked=False, bars=False, min0=True, legend_calcs=("lastNotNull", "max")):
    custom = {"drawStyle": "bars" if bars else "line", "lineWidth": 2, "fillOpacity": 80 if bars else 0, "showPoints": "never", "spanNulls": False,
              "stacking": {"mode": "normal" if stacked else "none", "group": "A"}, "axisBorderShow": False}
    defaults = {"unit": unit, "custom": custom, "color": {"mode": "palette-classic"}}
    if min0: defaults["min"] = 0
    add({"type": "timeseries", "title": title, "description": description, "targets": targets,
         "fieldConfig": {"defaults": defaults, "overrides": runner_overrides() if by_runner else []},
         "options": {"legend": {"displayMode": "table", "placement": "bottom", "showLegend": True, "calcs": list(legend_calcs)},
                     "tooltip": {"mode": "multi", "sort": "desc"}}}, w, h, x)

def name_instances():
    """The last panel's lines are named by scrape address: show the host's name and color instead."""
    panels[-1]["fieldConfig"]["overrides"] += [{"matcher": {"id": "byRegexp", "options": address}, "properties": [
        {"id": "displayName", "value": name}, {"id": "color", "value": {"mode": "fixed", "fixedColor": RUNNER_COLORS[name]}}]}
        for address, name in (("^127\\.0\\.0\\.1:.*", "PDX"), ("^action-delay-api-nl:.*", "AMS"))]

def quantile(q, metric, by="runner", selector=TSEL):
    return 'histogram_quantile(%s, sum by (le, %s) (rate(%s_bucket{%s}[$__rate_interval])))' % (q, by, metric, selector)

# ---- Is it running?
row("Now")
stat("Since a worker last heard from NATS", "The longest any table's worker has gone without an answer from NATS. Workers ask every 5 seconds, so with scrape timing this reads up to about 25. If it keeps climbing, NATS is unreachable, a worker has stopped, or ClickHouse is down and the workers keep sending it the rows they hold (then there are errors too).",
     'max by (runner) (time() - clickhouse_sync_last_fetch_timestamp_seconds{%s})' % SEL, "s", [(OK, None), (WARN, 30), (BAD, 120)], 0, decimals=0)
stat("Rows waiting", "Rows published by Core that this host has not been sent yet, all tables. Normally 0 to a few thousand.",
     'sum by (runner) (clickhouse_sync_consumer_pending{%s})' % SEL, "short", [(OK, None), (WARN, 5000), (BAD, 20000)], 4, decimals=0)
stat("Row delay, 95th percentile", "Last 5 minutes: from Core publishing a row to the row being in ClickHouse here. One value a batch, taken from its oldest row.",
     'histogram_quantile(0.95, sum by (le, runner) (rate(clickhouse_sync_row_delay_seconds_bucket{%s}[5m])))' % SEL, "s", [(OK, None), (WARN, 15), (BAD, 60)], 8, decimals=1)
stat("Errors, last hour", "Failed fetches, inserts, refused rows and so on. The breakdown is further down.",
     'sum by (runner) (increase(clickhouse_sync_errors_total{%s}[1h]))' % SEL, "short", [(OK, None), (BAD, 1)], 12, decimals=0)
stat("Rows a second", "Rows inserted, average over the last 5 minutes.",
     'sum by (runner) (rate(clickhouse_sync_rows_total{%s}[5m]))' % SEL, "short", [("text", None)], 16, decimals=0)
stat("Running", "Version, and the host's scrape address. A host missing here is not being scraped: the service is down or unreachable.",
     'clickhouse_sync_build_info{%s} * on (instance) group_left() up{job="clickhouse-sync"}' % SEL, "short", [("text", None)], 20, text=True)
panels[-1]["targets"][0]["legendFormat"] = "{{runner}} v{{version}} ({{goversion}})"
y[0] += 5

# ---- Is it keeping up, or slowing down?
row("Keeping up")
series("Rows inserted a second", "All selected tables. The hosts receive the same rows, so the lines should sit on top of each other.",
       [target('sum by (runner) (rate(clickhouse_sync_rows_total{%s}[$__rate_interval]))' % TSEL, "{{runner}}")], "short", 0)
series("Row delay: publish to in ClickHouse", "How long rows wait. The 95th percentile is the slow end; the median is the usual case. A rising line here is the service falling behind or slowing down.",
       [target(quantile("0.95", "clickhouse_sync_row_delay_seconds"), "{{runner}} 95th percentile"),
        target(quantile("0.5", "clickhouse_sync_row_delay_seconds"), "{{runner}} median", ref="B")], "s", 12)
panels[-1]["fieldConfig"]["overrides"] += [{"matcher": {"id": "byRegexp", "options": ".* median$"},
    "properties": [{"id": "custom.lineStyle", "value": {"fill": "dash", "dash": [6, 6]}}, {"id": "custom.lineWidth", "value": 1}]}]
y[0] += 8
series("ClickHouse insert time", "How long ClickHouse takes to accept one batch (up to 5,000 rows), 95th percentile.",
       [target(quantile("0.95", "clickhouse_sync_insert_duration_seconds"), "{{runner}}")], "s", 0, w=8)
series("Rows waiting", "Rows in the streams not yet sent to this host. A restart shows as a short spike that drains.",
       [target('sum by (runner) (clickhouse_sync_consumer_pending{%s})' % TSEL, "{{runner}}")], "short", 8, w=8)
series("Rows sent but not confirmed", "Solid: delivered and not yet acknowledged. A row that stays here is one ClickHouse keeps refusing; the reason is in the service's log.",
       [target('sum by (runner) (clickhouse_sync_consumer_ack_pending{%s})' % TSEL, "{{runner}} not yet acknowledged"),
        target('sum by (runner) (clickhouse_sync_consumer_redelivered{%s})' % TSEL, "{{runner}} delivered more than once", ref="B")], "short", 16, w=8)
panels[-1]["fieldConfig"]["overrides"] += [{"matcher": {"id": "byRegexp", "options": ".* more than once$"},
    "properties": [{"id": "custom.lineStyle", "value": {"fill": "dash", "dash": [6, 6]}}]}]
y[0] += 8
series("Rows a minute, by NATS server", "Which NATS server the rows came through. The main one carries most of them, the AMS one the Bunny jobs. A line at 0 means that Core there has stopped or cannot publish.",
       [target('sum by (nats) (rate(clickhouse_sync_rows_total{%s}[5m])) * 60 / count by (nats) (clickhouse_sync_nats_connected{%s})' % (TSEL, SEL), "{{nats}}")], "short", 0, w=8, by_runner=False)
series("Inserts a minute", "Each insert makes ClickHouse write a piece in the table and in every table prepared from it, so fewer is better.",
       [target('sum by (runner) (rate(clickhouse_sync_batches_total{%s}[5m])) * 60' % TSEL, "{{runner}}")], "short", 8, w=8)
series("Rows per insert", "Average over 5 minutes.",
       [target('sum by (runner) (rate(clickhouse_sync_rows_total{%s}[5m])) / sum by (runner) (rate(clickhouse_sync_batches_total{%s}[5m]))' % (TSEL, TSEL), "{{runner}}")], "short", 16, w=8)
y[0] += 8

# ---- What went wrong?
row("Errors and stops")
series("Errors by kind", "Per interval. fetch: NATS did not answer. insert: ClickHouse did not take a batch. row: ClickHouse refused one row (it stays in the stream). decode: a message could not be read. columns: the table could not be read. ack: a row went in but could not be confirmed. state: the consumer could not be read.",
       [target('sum by (runner, kind) (increase(clickhouse_sync_errors_total{%s}[$__rate_interval])) > 0' % TSEL, "{{runner}} {{kind}}")], "short", 0, by_runner=False, stacked=True, bars=True, legend_calcs=("sum",))
series("Seconds since each host's workers last heard from NATS", "The slowest table's worker on each host. Flat and under about 25 is healthy; a ramp is a stopped worker.",
       [target('max by (runner) (time() - clickhouse_sync_last_fetch_timestamp_seconds{%s})' % TSEL, "{{runner}}")], "s", 12, w=6)
series("NATS connection", "1 is connected. Reconnects are counted in the table below the chart.",
       [target('clickhouse_sync_nats_connected{%s}' % SEL, "{{runner}} to {{nats}}"),
        target('increase(clickhouse_sync_nats_reconnects_total{%s}[$__rate_interval]) > 0' % SEL, "{{runner}} to {{nats}}, reconnects", ref="B")], "short", 18, w=6, legend_calcs=("lastNotNull", "sum"))
y[0] += 8
series("Rows left out because they came twice", "NATS delivered a row again, or its sender posted it again. It was in ClickHouse already, so it was not inserted a second time. Nothing to do.",
       [target('sum by (runner) (increase(clickhouse_sync_repeats_total{%s}[$__rate_interval]))' % TSEL, "{{runner}}")], "short", 0, w=8, bars=True, legend_calcs=("sum",))
series("Batches ClickHouse left out", "ClickHouse had stored a batch without answering, for example because it was stopped just then, and left it out when it was sent again. One batch counts once for its table and once for each table prepared from it. Not measured on SIN.",
       [target('increase(ClickHouseProfileEvents_DuplicatedInsertedBlocks[$__rate_interval])', "{{instance}}")], "short", 8, w=8, by_runner=False, bars=True, legend_calcs=("sum",))
name_instances()
series("NATS storage in use", "Share of the space the streams may take. It fills while ClickHouse is down on a host. At 100% NATS refuses new rows, and they are lost.",
       [target('gnatsd_varz_jetstream_stats_storage / gnatsd_varz_jetstream_config_max_storage', "{{instance}}")], "percentunit", 16, w=8, by_runner=False)
panels[-1]["fieldConfig"]["defaults"]["max"] = 1
name_instances()
y[0] += 8

# ---- Which table?
row("By table")
table_targets = [
    target('sum by (runner, table) (increase(clickhouse_sync_rows_total{%s}[1h]))' % TSEL, "", instant=True, fmt="table", ref="A"),
    target('sum by (runner, table) (clickhouse_sync_consumer_pending{%s})' % TSEL, "", instant=True, fmt="table", ref="B"),
    target('max by (runner, table) (time() - (clickhouse_sync_last_insert_timestamp_seconds{%s} > 0))' % TSEL, "", instant=True, fmt="table", ref="C"),
    target('histogram_quantile(0.95, sum by (le, runner, table) (rate(clickhouse_sync_row_delay_seconds_bucket{%s}[1h])))' % TSEL, "", instant=True, fmt="table", ref="D"),
    target('histogram_quantile(0.95, sum by (le, runner, table) (rate(clickhouse_sync_insert_duration_seconds_bucket{%s}[1h])))' % TSEL, "", instant=True, fmt="table", ref="E"),
    target('sum by (runner, table) (increase(clickhouse_sync_errors_total{%s}[1h]))' % TSEL, "", instant=True, fmt="table", ref="F"),
]
names = {"Value #A": "Rows, last hour", "Value #B": "Rows waiting", "Value #C": "Since last insert", "Value #D": "Row delay p95, 1h", "Value #E": "Insert time p95, 1h", "Value #F": "Errors, last hour", "runner": "Host", "table": "Table"}
def col(name, props): return {"matcher": {"id": "byName", "options": name}, "properties": [{"id": k, "value": v} for k, v in props.items()]}
add({"type": "table", "title": "Each table on each host", "description": "Some tables only get rows a few times a day (cloudflare_colos, bunny_regions, api_errors): a long time since their last insert is normal. Empty means no rows since the service started.",
     "targets": table_targets,
     "transformations": [{"id": "merge", "options": {}},
                         {"id": "organize", "options": {"excludeByName": {"Time": True}, "renameByName": names,
                          "indexByName": {"table": 0, "runner": 1, "Value #A": 2, "Value #B": 3, "Value #C": 4, "Value #D": 5, "Value #E": 6, "Value #F": 7}}},
                         {"id": "sortBy", "options": {"sort": [{"field": "Table"}]}}],
     "fieldConfig": {"defaults": {"custom": {"align": "auto", "cellOptions": {"type": "auto"}}, "decimals": 0, "noValue": ""},
        "overrides": [col("Since last insert", {"unit": "s"}), col("Row delay p95, 1h", {"unit": "s", "decimals": 1}), col("Insert time p95, 1h", {"unit": "s", "decimals": 3}),
                      col("Errors, last hour", {"custom.cellOptions": {"type": "color-text"}, "thresholds": {"mode": "absolute", "steps": [{"color": "text", "value": None}, {"color": "red", "value": 1}]}}),
                      col("Rows waiting", {"custom.cellOptions": {"type": "color-text"}, "thresholds": {"mode": "absolute", "steps": [{"color": "text", "value": None}, {"color": WARN, "value": 5000}, {"color": "red", "value": 20000}]}})]},
     "options": {"showHeader": True, "cellHeight": "sm", "footer": {"show": False}}}, 24, 12, 0)
y[0] += 12
series("Rows inserted a second, busiest tables", "The 6 busiest selected tables on each host. Pick tables at the top of the page to see others.",
       [target('topk(6, sum by (runner, table) (rate(clickhouse_sync_rows_total{%s}[$__rate_interval])))' % TSEL, "{{runner}} {{table}}")], "short", 0, by_runner=False)
series("Row delay by table, 95th percentile", "The 6 slowest selected tables on each host.",
       [target('topk(6, %s)' % quantile("0.95", "clickhouse_sync_row_delay_seconds", by="runner, table"), "{{runner}} {{table}}")], "s", 12, by_runner=False)
y[0] += 8

# ---- Is the process itself degrading?
row("The process")
series("Memory", "Resident memory of the service. It should be flat; steady growth over days is a leak.",
       [target('process_resident_memory_bytes{job="clickhouse-sync"} * on (instance) group_left(runner) clickhouse_sync_build_info{%s}' % SEL, "{{runner}}")], "bytes", 0, w=8)
series("CPU", "Share of one core.",
       [target('rate(process_cpu_seconds_total{job="clickhouse-sync"}[$__rate_interval]) * on (instance) group_left(runner) clickhouse_sync_build_info{%s}' % SEL, "{{runner}}")], "percentunit", 8, w=8)
series("Goroutines", "Should be flat, about 50. Growth means something is not finishing.",
       [target('go_goroutines{job="clickhouse-sync"} * on (instance) group_left(runner) clickhouse_sync_build_info{%s}' % SEL, "{{runner}}")], "short", 16, w=8)

def variable(name, label, query, multi=True):
    return {"name": name, "label": label, "type": "query", "datasource": DS, "query": {"query": query, "refId": "v"}, "definition": query,
            "refresh": 2, "sort": 1, "multi": multi, "includeAll": multi, "allValue": ".*", "current": {"selected": True, "text": ["All"], "value": ["$__all"]}}

dashboard = {
    "uid": "clickhouse-sync", "title": "ClickHouse Sync", "tags": ["action-delay", "clickhouse-sync"], "timezone": "utc", "editable": True,
    "description": "clickhouse-sync copies the rows Core publishes on NATS into ClickHouse on the AMS and SIN core hosts.",
    "schemaVersion": 39, "version": 1, "refresh": "30s", "time": {"from": "now-6h", "to": "now"}, "graphTooltip": 1,
    "templating": {"list": [
        {"name": "datasource", "label": "Data source", "type": "datasource", "query": "prometheus", "current": {"text": "prometheus", "value": "prometheus"}, "hide": 2},
        variable("runner", "Host", "label_values(clickhouse_sync_build_info, runner)"),
        variable("table", "Table", 'label_values(clickhouse_sync_rows_total{runner=~"$runner"}, table)')]},
    "annotations": {"list": [{"name": "Service restarts", "datasource": DS, "enable": True, "iconColor": "#8e8e8e",
        "expr": 'changes(process_start_time_seconds{job="clickhouse-sync"}[1m]) > 0', "titleFormat": "clickhouse-sync restarted", "textFormat": "{{instance}}"}]},
    "panels": panels,
}
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "clickhouse-sync.json")
json.dump(dashboard, open(out, "w"), indent=1)
print("wrote", out, len(panels), "panels")
