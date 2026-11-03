#!/usr/bin/env python3
"""Generates adp-worker-dashboard.json (Grafana) for the Go worker's /metrics. Run: python3 gen_dashboard.py"""
import json

DS = {"type": "prometheus", "uid": "${datasource}"}
SEL = 'instance=~"$instance"'
# location comes from build_info; join it onto any per-instance series
LOC = '* on(instance) group_left(location) adp_worker_build_info{%s}' % SEL

panels, y, pid = [], 0, 0


def nid():
    global pid
    pid += 1
    return pid


def row(title):
    global y
    panels.append({"type": "row", "title": title, "id": nid(), "gridPos": {"h": 1, "w": 24, "x": 0, "y": y}, "collapsed": False})
    y += 1


def target(expr, legend="", fmt=None, instant=False, ref="A"):
    t = {"datasource": DS, "expr": expr, "legendFormat": legend, "refId": ref}
    if fmt:
        t["format"] = fmt
    if instant:
        t["instant"], t["range"] = True, False
    return t


def panel(kind, title, targets, x, w, h, unit=None, desc="", stack=False, extra=None, overrides=None):
    p = {"type": kind, "title": title, "id": nid(), "datasource": DS, "description": desc,
         "gridPos": {"h": h, "w": w, "x": x, "y": y}, "targets": targets,
         "fieldConfig": {"defaults": {}, "overrides": overrides or []}, "options": {}}
    if unit:
        p["fieldConfig"]["defaults"]["unit"] = unit
    if kind == "timeseries":
        p["fieldConfig"]["defaults"]["custom"] = {"lineWidth": 1, "fillOpacity": 25 if stack else 8, "showPoints": "never",
                                                  "stacking": {"mode": "normal" if stack else "none"}}
        p["options"] = {"legend": {"displayMode": "table", "placement": "right", "calcs": ["mean", "max"], "sortBy": "Max", "sortDesc": True},
                        "tooltip": {"mode": "multi", "sort": "desc"}}
    if kind == "stat":
        p["options"] = {"reduceOptions": {"calcs": ["lastNotNull"]}, "colorMode": "value", "graphMode": "area", "textMode": "value"}
    if extra:
        for k, v in extra.items():
            p[k] = v
    panels.append(p)
    return p


def advance(h):
    global y
    y += h


R = "$__rate_interval"

# ---------------------------------------------------------------- overview
row("Overview")
panel("stat", "Workers up", [target('count(up{job="adp-worker", %s} == 1)' % SEL)], 0, 3, 4,
      desc="Scrape targets answering /metrics.")
panel("stat", "Requests / s", [target('sum(rate(adp_worker_requests_total{%s}[%s]))' % (SEL, R))], 3, 3, 4, unit="reqps")
panel("stat", "Failure %", [target('sum(rate(adp_worker_requests_total{%s, outcome!="ok"}[%s])) / sum(rate(adp_worker_requests_total{%s}[%s]))' % (SEL, R, SEL, R))],
      6, 3, 4, unit="percentunit", desc="Requests that did not get an answer from the target (any FailureKind).",
      extra={"fieldConfig": {"defaults": {"unit": "percentunit", "thresholds": {"mode": "absolute", "steps": [
          {"color": "green", "value": None}, {"color": "orange", "value": 0.02}, {"color": "red", "value": 0.1}]}}, "overrides": []}})
panel("stat", "p95 latency (http)", [target('histogram_quantile(0.95, sum by (le) (rate(adp_worker_request_duration_seconds_bucket{%s, type="http"}[%s])))' % (SEL, R))],
      9, 3, 4, unit="s")
panel("stat", "In flight", [target('sum(adp_worker_inflight_requests{%s})' % SEL)], 12, 3, 4)
panel("stat", "Retries / s", [target('sum(rate(adp_worker_retries_total{%s}[%s]))' % (SEL, R))], 15, 3, 4, unit="reqps")
panel("stat", "Panics (range)", [target('sum(increase(adp_worker_panics_recovered_total{%s}[$__range])) or vector(0)' % SEL)], 18, 3, 4,
      extra={"fieldConfig": {"defaults": {"thresholds": {"mode": "absolute", "steps": [{"color": "green", "value": None}, {"color": "red", "value": 1}]}}, "overrides": []}})
panel("stat", "NATS links down", [target('count(adp_worker_nats_connected{%s} == 0) or vector(0)' % SEL)], 21, 3, 4,
      extra={"fieldConfig": {"defaults": {"thresholds": {"mode": "absolute", "steps": [{"color": "green", "value": None}, {"color": "red", "value": 1}]}}, "overrides": []}})
advance(4)

panel("table", "Workers", [
    target('max by (instance, location, version) (adp_worker_build_info{%s})' % SEL, fmt="table", instant=True, ref="A"),
    target('sum by (instance) (rate(adp_worker_requests_total{%s}[5m]))' % SEL, fmt="table", instant=True, ref="B"),
    target('sum by (instance) (rate(adp_worker_requests_total{%s, outcome!="ok"}[5m])) / sum by (instance) (rate(adp_worker_requests_total{%s}[5m]))' % (SEL, SEL), fmt="table", instant=True, ref="C"),
    target('histogram_quantile(0.95, sum by (instance, le) (rate(adp_worker_request_duration_seconds_bucket{%s, type="http"}[5m])))' % SEL, fmt="table", instant=True, ref="D"),
    target('process_resident_memory_bytes{job="adp-worker", %s}' % SEL, fmt="table", instant=True, ref="E"),
    target('sum by (instance) (adp_worker_nats_connected{%s})' % SEL, fmt="table", instant=True, ref="F"),
], 0, 24, 8, extra={
    "transformations": [
        {"id": "merge", "options": {}},
        {"id": "organize", "options": {"excludeByName": {"Time": True, "Value #A": True, "job": True, "__name__": True},
                                       "renameByName": {"Value #B": "req/s", "Value #C": "failure %", "Value #D": "p95 http", "Value #E": "memory", "Value #F": "NATS links"}}},
        {"id": "sortBy", "options": {"sort": [{"field": "location"}]}}],
    "fieldConfig": {"defaults": {}, "overrides": [
        {"matcher": {"id": "byName", "options": "req/s"}, "properties": [{"id": "unit", "value": "reqps"}, {"id": "decimals", "value": 2}]},
        {"matcher": {"id": "byName", "options": "failure %"}, "properties": [{"id": "unit", "value": "percentunit"}, {"id": "custom.cellOptions", "value": {"type": "color-text"}},
                                                                            {"id": "thresholds", "value": {"mode": "absolute", "steps": [{"color": "green", "value": None}, {"color": "orange", "value": 0.02}, {"color": "red", "value": 0.1}]}}]},
        {"matcher": {"id": "byName", "options": "p95 http"}, "properties": [{"id": "unit", "value": "s"}]},
        {"matcher": {"id": "byName", "options": "memory"}, "properties": [{"id": "unit", "value": "bytes"}]}]}})
advance(8)

# ---------------------------------------------------------------- requests
row("Requests")
panel("timeseries", "Requests / s by location", [target('sum by (location) (rate(adp_worker_requests_total{%s}[%s]) %s)' % (SEL, R, LOC), "{{location}}")],
      0, 12, 8, unit="reqps", stack=True,
      desc="Core loops wait for each answer, so locations far from both NATS servers get fewer requests.")
panel("timeseries", "Requests / s by type", [target('sum by (type) (rate(adp_worker_requests_total{%s}[%s]))' % (SEL, R), "{{type}}")], 12, 12, 8, unit="reqps", stack=True)
advance(8)
panel("timeseries", "Failures / s by kind", [target('sum by (type, outcome) (rate(adp_worker_requests_total{%s, outcome!="ok"}[%s]))' % (SEL, R), "{{type}} {{outcome}}")],
      0, 12, 8, unit="reqps", stack=True, desc="FailureKind: timeout, connect, dns, tls, protocol, body_too_large, internal.")
panel("timeseries", "Failures / s by location", [target('sum by (location) (rate(adp_worker_requests_total{%s, outcome!="ok"}[%s]) %s)' % (SEL, R, LOC), "{{location}}")],
      12, 12, 8, unit="reqps", stack=True)
advance(8)
panel("timeseries", "Latency percentiles by type", [
    target('histogram_quantile(%s, sum by (le, type) (rate(adp_worker_request_duration_seconds_bucket{%s}[%s])))' % (q, SEL, R), "{{type}} p%s" % int(float(q) * 100), ref=r)
    for q, r in (("0.5", "A"), ("0.95", "B"), ("0.99", "C"))], 0, 12, 8, unit="s",
    desc="Measured ResponseTimeMs (DNS excluded for HTTP) / ping average.")
panel("heatmap", "HTTP latency distribution", [target('sum by (le) (increase(adp_worker_request_duration_seconds_bucket{%s, type="http"}[$__interval]))' % SEL, "{{le}}", fmt="heatmap")],
      12, 12, 8, extra={"options": {"calculate": False, "yAxis": {"unit": "s"}, "color": {"scheme": "Spectral", "mode": "scheme"}, "cellGap": 1}})
advance(8)
panel("timeseries", "In flight by location", [target('sum by (location) (adp_worker_inflight_requests{%s} %s)' % (SEL, LOC), "{{location}}")],
      0, 12, 8, desc="Core-job bursts show here as short spikes.")
panel("timeseries", "Retries / s by type", [target('sum by (type) (rate(adp_worker_retries_total{%s}[%s]))' % (SEL, R), "{{type}}")], 12, 12, 8, unit="reqps")
advance(8)

# ---------------------------------------------------------------- hosts
row("Targets (top 100 hosts per worker, rest as _other)")
panel("table", "Top hosts", [
    target('topk(50, sum by (type, host) (rate(adp_worker_host_requests_total{%s}[5m])))' % SEL, fmt="table", instant=True, ref="A"),
    target('sum by (type, host) (rate(adp_worker_host_requests_total{%s, outcome!="ok"}[5m])) / sum by (type, host) (rate(adp_worker_host_requests_total{%s}[5m]))' % (SEL, SEL), fmt="table", instant=True, ref="B"),
    target('sum by (type, host) (rate(adp_worker_host_request_duration_seconds_sum{%s}[5m])) / sum by (type, host) (rate(adp_worker_host_request_duration_seconds_count{%s}[5m]))' % (SEL, SEL), fmt="table", instant=True, ref="C"),
    target('sum by (type, host) (rate(adp_worker_host_retries_total{%s}[5m]))' % SEL, fmt="table", instant=True, ref="D"),
], 0, 24, 10, extra={
    "transformations": [
        {"id": "merge", "options": {}},
        {"id": "filterByValue", "options": {"filters": [{"fieldName": "Value #A", "config": {"id": "isNull"}}], "type": "exclude", "match": "any"}},
        {"id": "organize", "options": {"excludeByName": {"Time": True},
                                       "renameByName": {"Value #A": "req/s", "Value #B": "failure %", "Value #C": "avg latency", "Value #D": "retries/s"}}},
        {"id": "sortBy", "options": {"sort": [{"field": "req/s", "desc": True}]}}],
    "fieldConfig": {"defaults": {}, "overrides": [
        {"matcher": {"id": "byName", "options": "req/s"}, "properties": [{"id": "unit", "value": "reqps"}, {"id": "decimals", "value": 2}]},
        {"matcher": {"id": "byName", "options": "retries/s"}, "properties": [{"id": "unit", "value": "reqps"}, {"id": "decimals", "value": 3}]},
        {"matcher": {"id": "byName", "options": "failure %"}, "properties": [{"id": "unit", "value": "percentunit"}, {"id": "custom.cellOptions", "value": {"type": "color-background", "mode": "gradient"}},
                                                                            {"id": "thresholds", "value": {"mode": "absolute", "steps": [{"color": "transparent", "value": None}, {"color": "orange", "value": 0.02}, {"color": "red", "value": 0.1}]}}]},
        {"matcher": {"id": "byName", "options": "avg latency"}, "properties": [{"id": "unit", "value": "s"}]}]}})
advance(10)
panel("timeseries", "Avg latency, busiest HTTP hosts", [target(
    'topk(10, sum by (host) (rate(adp_worker_host_request_duration_seconds_sum{%s, type="http"}[%s])) / sum by (host) (rate(adp_worker_host_request_duration_seconds_count{%s, type="http"}[%s])))' % (SEL, R, SEL, R), "{{host}}")],
    0, 12, 8, unit="s")
panel("timeseries", "HTTP status classes / s", [target('sum by (class) (rate(adp_worker_http_responses_total{%s}[%s]))' % (SEL, R), "{{class}}")],
      12, 12, 8, unit="reqps", stack=True, overrides=[
          {"matcher": {"id": "byName", "options": c}, "properties": [{"id": "color", "value": {"mode": "fixed", "fixedColor": col}}]}
          for c, col in (("2xx", "green"), ("3xx", "blue"), ("4xx", "orange"), ("5xx", "red"))])
advance(8)
panel("timeseries", "Connection reuse ratio by host", [target(
    'topk(10, sum by (host) (rate(adp_worker_http_connections_total{%s, reused="true"}[%s])) / sum by (host) (rate(adp_worker_http_connections_total{%s}[%s])))' % (SEL, R, SEL, R), "{{host}}")],
    0, 12, 8, unit="percentunit", desc="Share of requests that rode an already-open connection (EnableConnectionReuse).")
panel("timeseries", "5xx / s by host", [target('topk(10, sum by (host) (rate(adp_worker_http_responses_total{%s, class="5xx"}[%s])))' % (SEL, R), "{{host}}")],
      12, 12, 8, unit="reqps")
advance(8)

# ---------------------------------------------------------------- dns & ping
row("DNS and ping")
panel("timeseries", "DNS response codes / s", [target('sum by (rcode) (rate(adp_worker_dns_responses_total{%s}[%s]))' % (SEL, R), "{{rcode}}")],
      0, 8, 8, unit="reqps", stack=True)
panel("timeseries", "DNS tries with no answer (loss) / s", [target('sum by (host) (rate(adp_worker_dns_tries_unanswered_total{%s}[%s]) %s)' % (SEL, R, LOC.replace("location)", "location)")), "{{host}}")],
      8, 8, 8, unit="reqps", desc="UDP tries that timed out and were retried, per DNS server (packet loss).")
panel("timeseries", "Ping loss % by host", [target(
    'topk(10, 1 - sum by (host) (rate(adp_worker_ping_packets_received_total{%s}[%s])) / sum by (host) (rate(adp_worker_ping_packets_sent_total{%s}[%s])))' % (SEL, R, SEL, R), "{{host}}")],
    16, 8, 8, unit="percentunit")
advance(8)
panel("timeseries", "Ping avg RTT by location", [target(
    'sum by (location) (rate(adp_worker_host_request_duration_seconds_sum{%s, type="ping"}[%s]) %s) / sum by (location) (rate(adp_worker_host_request_duration_seconds_count{%s, type="ping"}[%s]) %s)' % (SEL, R, LOC, SEL, R, LOC), "{{location}}")],
    0, 12, 8, unit="s")
panel("timeseries", "DNS avg latency by server", [target(
    'topk(10, sum by (host) (rate(adp_worker_host_request_duration_seconds_sum{%s, type="dns"}[%s])) / sum by (host) (rate(adp_worker_host_request_duration_seconds_count{%s, type="dns"}[%s])))' % (SEL, R, SEL, R), "{{host}}")],
    12, 12, 8, unit="s")
advance(8)

# ---------------------------------------------------------------- nats & process
row("NATS and process")
panel("timeseries", "NATS connected", [target('adp_worker_nats_connected{%s} %s' % (SEL, LOC), "{{location}} {{server}}")],
      0, 8, 8, extra={"fieldConfig": {"defaults": {"min": 0, "max": 1, "custom": {"lineWidth": 1, "showPoints": "never"}}, "overrides": []}})
panel("timeseries", "NATS messages / s", [target('sum by (direction, compressed) (rate(adp_worker_nats_messages_total{%s}[%s]))' % (SEL, R), "{{direction}} compressed={{compressed}}")],
      8, 8, 8, unit="reqps")
panel("timeseries", "NATS bytes / s", [target('sum by (direction) (rate(adp_worker_nats_bytes_total{%s}[%s]))' % (SEL, R), "{{direction}}")], 16, 8, 8, unit="Bps")
advance(8)
panel("timeseries", "Reconnects, bad requests, panics", [
    target('sum by (location) (increase(adp_worker_nats_reconnects_total{%s}[%s]) %s)' % (SEL, R, LOC), "reconnects {{location}}", ref="A"),
    target('sum by (type) (increase(adp_worker_nats_bad_requests_total{%s}[%s]))' % (SEL, R), "bad requests {{type}}", ref="B"),
    target('sum by (type) (increase(adp_worker_panics_recovered_total{%s}[%s]))' % (SEL, R), "panics {{type}}", ref="C")], 0, 8, 8)
panel("timeseries", "Memory (RSS) by location", [target('process_resident_memory_bytes{job="adp-worker", %s} %s' % (SEL, LOC), "{{location}}")], 8, 8, 8, unit="bytes")
panel("timeseries", "CPU by location", [target('rate(process_cpu_seconds_total{job="adp-worker", %s}[%s]) %s' % (SEL, R, LOC), "{{location}}")], 16, 8, 8, unit="percentunit")
advance(8)
panel("timeseries", "Goroutines by location", [target('go_goroutines{job="adp-worker", %s} %s' % (SEL, LOC), "{{location}}")], 0, 12, 7)
panel("timeseries", "GC pause p99 by location", [target('go_gc_duration_seconds{job="adp-worker", quantile="1", %s} %s' % (SEL, LOC), "{{location}}")], 12, 12, 7, unit="s")
advance(7)

dashboard = {
    "__inputs": [{"name": "DS_PROMETHEUS", "label": "Prometheus / VictoriaMetrics", "type": "datasource", "pluginId": "prometheus", "pluginName": "Prometheus"}],
    "title": "Action Delay API — Go workers",
    "uid": "adp-go-workers",
    "description": "Go worker /metrics (job adp-worker): requests, failures, latency, per-target hosts, DNS/ping loss, NATS, process.",
    "tags": ["action-delay-api", "worker"],
    "timezone": "browser",
    "schemaVersion": 41,
    "version": 1,
    "refresh": "30s",
    "time": {"from": "now-6h", "to": "now"},
    "graphTooltip": 1,
    "templating": {"list": [
        {"name": "datasource", "label": "Data source", "type": "datasource", "query": "prometheus", "current": {}, "hide": 0},
        {"name": "location", "label": "Location", "type": "query", "datasource": DS, "query": {"query": "label_values(adp_worker_build_info, location)", "refId": "loc"},
         "definition": "label_values(adp_worker_build_info, location)", "multi": True, "includeAll": True, "allValue": ".*", "current": {"text": "All", "value": "$__all"}, "refresh": 2, "sort": 1},
        {"name": "instance", "label": "Instance", "type": "query", "datasource": DS,
         "query": {"query": 'label_values(adp_worker_build_info{location=~"$location"}, instance)', "refId": "inst"},
         "definition": 'label_values(adp_worker_build_info{location=~"$location"}, instance)', "multi": True, "includeAll": True, "allValue": ".*",
         "current": {"text": "All", "value": "$__all"}, "refresh": 2, "sort": 1, "hide": 0},
    ]},
    "annotations": {"list": []},
    "panels": panels,
}

with open("adp-worker-dashboard.json", "w") as f:
    json.dump(dashboard, f, indent=2)
print(f"wrote adp-worker-dashboard.json: {len(panels)} panels")
