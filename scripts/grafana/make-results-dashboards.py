#!/usr/bin/env python3
"""Writes the dashboards about what the tests measure (adp-providers, adp-performance, adp-places, adp-routing, adp-failures, adp-ai)
and about the workers (adp-workers). Run it after a change here, then install the files as README.md says."""
import json, pathlib

OUT = pathlib.Path(__file__).parent
CLICKHOUSE = {"type": "grafana-clickhouse-datasource", "uid": "f8f52a14-0fa5-4e49-952b-63417c42efdb"}
POSTGRES = {"type": "grafana-postgresql-datasource", "uid": "e121bbc6-c81f-495f-9161-39fb0740238e"}
METRICS = {"type": "prometheus", "uid": "JiVXmw9nz"}

# A provider has the same color everywhere.
COLORS = {"Cloudflare": "#e0812b", "AWS": "#d4b52e", "Google": "#35a667", "Azure": "#4fb8d8", "Bunny": "#3987e5", "Fastly": "#e0524f",
          "Vercel": "#d8dbe2", "Vultr": "#9a7ff0", "GoDaddy": "#c45fb0", "Tigris": "#b08968", "Turso": "#6fcf97", "Backblaze": "#a3485a", "Xenyth": "#7d8597"}
DASH = {"id": "custom.lineStyle", "value": {"fill": "dash", "dash": [8, 6]}}

# The same change at each provider, as in the website's src/data/sites.ts.
CHANGES = [
    ("Update a DNS record", [("dns", "Cloudflare", ""), ("bunnydns", "Bunny", ""), ("googledns", "Google", ""), ("awsdns", "AWS", ""), ("azuredns", "Azure", ""),
                             ("verceldns", "Vercel", ""), ("vultrdns", "Vultr", ""), ("godaddydns", "GoDaddy", "")]),
    ("Purge a cached file", [("purge", "Cloudflare", ""), ("purgetag", "Cloudflare", "by tag"), ("bunnypurge", "Bunny", ""), ("googlepurge", "Google", ""), ("awspurge", "AWS", ""),
                             ("azurepurge", "Azure", ""), ("fastlypurge", "Fastly", ""), ("vercelpurge", "Vercel", "by tag")]),
    ("Change a firewall rule", [("waf", "Cloudflare", ""), ("bunnyshieldrule", "Bunny", ""), ("googlearmor", "Google", ""), ("awswaf", "AWS", ""), ("azurefirewall", "Azure", ""),
                                ("vercelfirewall", "Vercel", "")]),
    ("Deploy edge code", [("worker", "Cloudflare", ""), ("bunnyedgescript", "Bunny", ""), ("awsfunction", "AWS", "")]),
    ("Change a redirect", [("pagerule", "Cloudflare", ""), ("bunnyedgerule", "Bunny", ""), ("googlelb", "Google", ""), ("fastlyconfig", "Fastly", ""), ("fastlydictionary", "Fastly", "by dictionary")]),
]

# Performance tests that ask for the same thing, after the website's experimentComparisons.ts.
TESTS = [
    ("Cached file at each CDN", "A small file over an open connection. Bunny's and Cloudflare's are 10 kB, the others under 100 bytes.",
     [("cloudflare-workerassets-uncached-10kb", "Cloudflare", ""), ("bunny-ssdstorage-cached-10kb", "Bunny", ""), ("googlecloud-cdn-cached-static", "Google", ""), ("aws-cloudfront-cached-static", "AWS", ""),
      ("azure-frontdoor-cached-static", "Azure", ""), ("fastly-cdn-cached-static", "Fastly", ""), ("vercel-cached-static", "Vercel", "")]),
    ("Edge code", "A program at the edge that builds its answer of about 10 kB. CloudFront Functions return a few words.",
     [("cloudflare-worker-uncached-10kb", "Cloudflare", ""), ("bunny-scripts-uncached-10kb", "Bunny", ""), ("aws-cloudfront-functions-helloworld", "AWS", ""), ("fastly-compute-uncached-10kb", "Fastly", ""),
      ("vercel-functions-uncached-10kb", "Vercel", "")]),
    ("New connection: HTTP/2 and HTTP/3", "The same small file on a new connection every time. Dashed: HTTP/3, which needs one round trip less.",
     [(f"{cdn}-http{v}-nokeepalive", name, "HTTP/3" if v == 3 else "") for cdn, name in (("cloudflare-cdn", "Cloudflare"), ("googlecloud-cdn", "Google"), ("aws-cloudfront", "AWS"), ("fastly-compute", "Fastly")) for v in (2, 3)]),
    ("Storage in US East: download", "10 kB straight from the storage. Backblaze is in US West.",
     [("cloudflare-r2-enam-download-10kb", "Cloudflare", ""), ("aws-storage-enam-download-10kb", "AWS", ""), ("googlecloud-storage-enam-download-10kb", "Google", ""), ("azure-storage-enam-download-10kb", "Azure", ""),
      ("fastly-storage-enam-download-10kb", "Fastly", ""), ("fly-tigris-download-10kb", "Tigris", ""), ("backblaze-b2-wnam-download-10kb", "Backblaze", ""), ("xenyth-os-iad-download-10kb", "Xenyth", "")]),
    ("Storage in US East: upload", "10 kB straight to the storage. Backblaze is in US West.",
     [("cloudflare-r2-enam-upload-10kb", "Cloudflare", ""), ("aws-storage-enam-upload-10kb", "AWS", ""), ("googlecloud-storage-enam-upload-10kb", "Google", ""), ("azure-storage-enam-upload-10kb", "Azure", ""),
      ("fastly-storage-enam-upload-10kb", "Fastly", ""), ("fly-tigris-upload-10kb", "Tigris", ""), ("backblaze-b2-wnam-upload-10kb", "Backblaze", ""), ("xenyth-os-iad-upload-10kb", "Xenyth", "")]),
    ("Databases in US East", "One small read through a program next to the database, from the places near it.",
     [("cloudflare-d1-enam-worker", "Cloudflare", "D1"), ("turso-db-enam-worker", "Turso", ""), ("bunny-database-enam-script", "Bunny", ""), ("aws-dsql-enam-lambda", "AWS", "DSQL"),
      ("aws-dynamodb-enam-lambda", "AWS", "DynamoDB"), ("azure-cosmosdb-enam-containerapp", "Azure", "Cosmos DB")]),
    ("Hosted programs", "Hello world from a function or container, asked from places in the US.",
     [("cloudflare-containers-uncached-hello-world", "Cloudflare", ""), ("aws-lambda-uncached-hello-world", "AWS", ".NET"), ("aws-lambda-uncached-hello-world-go", "AWS", "Go"),
      ("googlecloud-run-uncached-hello-world", "Google", ""), ("azure-containerapp-uncached-hello-world", "Azure", "")]),
]
PLANS = [("Free", "-free-plan"), ("Pro", "-pro-plan"), ("Business", "-business-plan"), ("Enterprise", ""), ("Argo", "-argo"), ("Spectrum", "-spectrum")]
PLAN_COLORS = {"Free": "#e0524f", "Pro": "#e0812b", "Business": "#d4b52e", "Enterprise": "#3987e5", "Argo": "#4fb8d8", "Spectrum": "#35a667"}
OUTCOMES = {"cancelled": ("Not there in time", "#7d8597"), "transport_failed": ("Worker didn't answer", "#9a7ff0"), "probe_failed": ("Couldn't connect", "#e0812b"),
            "upstream_timeout": ("Provider timed out", "#d4b52e"), "upstream_status": ("Provider answered with an error", "#e0524f")}


class Board:
    def __init__(self, uid, title, text, since, variables=(), refresh="5m"):
        self.uid, self.panels, self.x, self.y, self.h = uid, [], 0, 0, 0
        self.board = {"uid": uid, "title": "Action Delay API / " + title, "description": text, "tags": ["action-delay-api"], "schemaVersion": 41, "version": 1,
                      "editable": True, "refresh": refresh, "time": {"from": since, "to": "now"}, "timezone": "", "annotations": {"list": []},
                      "links": [{"type": "dashboards", "tags": ["action-delay-api"], "title": "Action Delay API", "asDropdown": True, "icon": "external link", "includeVars": False,
                                 "keepTime": False, "targetBlank": False}], "templating": {"list": list(variables)}, "panels": self.panels}

    def add(self, kind, title, text, targets, w, h, unit=None, defaults=None, overrides=(), options=None, transformations=(), **more):
        if self.x + w > 24: self.x, self.y, self.h = 0, self.y + self.h, 0
        source = targets[0]["datasource"]
        fields = {"color": {"mode": "palette-classic"}, **({"unit": unit} if unit else {}), **(defaults or {})}
        self.panels.append({"id": len(self.panels) + 1, "type": kind, "title": title, "description": text, "datasource": source, "targets": targets,
                            "gridPos": {"x": self.x, "y": self.y, "w": w, "h": h}, "fieldConfig": {"defaults": fields, "overrides": list(overrides)},
                            "options": options or {}, "transformations": list(transformations), **more})
        self.x, self.h = self.x + w, max(self.h, h)

    def row(self, title):
        self.y, self.x, self.h = self.y + self.h, 0, 0
        self.panels.append({"id": len(self.panels) + 1, "type": "row", "title": title, "collapsed": False, "gridPos": {"x": 0, "y": self.y, "w": 24, "h": 1}, "panels": []})
        self.y += 1

    def stat(self, title, text, target, w=6, h=4, unit="short", steps=None, **defaults):
        steps = steps or [{"color": "text", "value": None}]
        self.add("stat", title, text, [target], w, h, unit, {"color": {"mode": "thresholds"}, "thresholds": {"mode": "absolute", "steps": steps}, **defaults},
                 options={"reduceOptions": {"calcs": ["lastNotNull"], "fields": "", "values": False}, "colorMode": "value", "graphMode": "none", "textMode": "value", "justifyMode": "center"})

    def lines(self, title, text, targets, w, h=9, unit="s", overrides=(), log=False, bars=False, width="30m", legend=True, name="${__field.labels.line}", **defaults):
        custom = {"lineWidth": 0 if bars else 2, "fillOpacity": 80 if bars else 0, "drawStyle": "bars" if bars else "line", "showPoints": "never", "spanNulls": not bars, "axisSoftMin": 0,
                  "stacking": {"mode": "normal" if bars else "none", "group": "A"}, "scaleDistribution": {"type": "log", "log": 10} if log else {"type": "linear"}}
        self.add("timeseries", title, text, targets, w, h, unit, {"custom": custom, **({"displayName": name} if name else {}), **defaults}, overrides, interval=width,
                 options={"legend": {"displayMode": "list", "placement": "bottom", "showLegend": legend}, "tooltip": {"mode": "multi", "sort": "desc"}})

    def table(self, title, text, target, w, h=9, columns=None, sort=None, transformations=(), overrides=(), **defaults):
        rules = [{"matcher": {"id": "byName", "options": name}, "properties": [{"id": k, "value": v} for k, v in props.items()]} for name, props in (columns or {}).items()]
        self.add("table", title, text, [target] if isinstance(target, dict) else target, w, h, None, {"custom": {"align": "auto", "filterable": False, "minWidth": 60}, "color": {"mode": "thresholds"},
                 "thresholds": {"mode": "absolute", "steps": [{"color": "text", "value": None}]}, **defaults}, rules + list(overrides),
                 options={"showHeader": True, "cellHeight": "sm", **({"sortBy": [{"displayName": sort[0], "desc": sort[1]}]} if sort else {})}, transformations=transformations)

    def save(self):
        (OUT / f"{self.uid}.json").write_text(json.dumps(self.board, indent=1) + "\n")
        print(self.uid, len(self.panels), "panels")


def sql(text, table=False, ref="A"):
    return {"datasource": CLICKHOUSE, "refId": ref, "editorType": "sql", "rawSql": " ".join(text.split()), "format": 1 if table else 0, "queryType": "table" if table else "timeseries"}

def metric(text, legend="", ref="A", instant=False, table=False):
    return {"datasource": METRICS, "refId": ref, "expr": " ".join(text.split()), "legendFormat": legend, "editorMode": "code", "range": not instant, "instant": instant, "format": "table" if table else "time_series"}

def choice(name, label, query, current, source=CLICKHOUSE, multi=False):
    return {"name": name, "label": label, "type": "query", "datasource": source, "query": query if source is POSTGRES else {"query": query, "rawSql": query, "refId": name}, "definition": query, "refresh": 1,
            "sort": 0, "multi": multi, "includeAll": False, "current": {"text": current, "value": current}}

def hidden(name, query):
    """A list from Postgres for ClickHouse's transform(), which knows the places and data centers only by their codes."""
    return {"name": name, "type": "query", "datasource": POSTGRES, "query": query, "definition": query, "refresh": 1, "hide": 2, "skipUrlSync": True, "sort": 0, "multi": False, "includeAll": False}

def places(*columns):
    wanted = {"place": 'quote_literal("LocationName")', "place_city": 'quote_literal("FriendlyLocationName")', "place_continent": 'quote_literal("FriendlyRegionName")',
              "place_lat": '"LocationLatitude"::float8::text', "place_lon": '"LocationLongitude"::float8::text'}
    return [hidden(c, f'select string_agg({wanted[c]}, \',\' order by "LocationName") from "LocationData" where "Enabled"') for c in ("place", *columns)]

def data_centers():
    return [hidden(n, f'select string_agg(quote_literal({c}), \',\' order by "ColoId") from "ColoData" where "IATA" is not null and "FriendlyRegionName" is not null')
            for n, c in (("center", '"ColoId"::text'), ("center_code", '"IATA"'), ("center_continent", '"FriendlyRegionName"'))]

def listed(values): return "[" + ",".join("'" + v.replace("'", "''") + "'" for v in values) + "]"
def among(values): return "(" + listed(values)[1:-1] + ")"
def named(column, pairs): return f"transform({column}, {listed(a for a, _ in pairs)}, {listed(b for _, b in pairs)}, toString({column}))"
def label(provider, detail): return provider + (", " + detail if detail else "")
def color(name, value, *more): return {"matcher": {"id": "byRegexp", "options": f"/^(.* )?{name}$/"}, "properties": [{"id": "color", "value": {"mode": "fixed", "fixedColor": value}}, *more]}
def of_places(column, name="place_city", other="''"): return f"transform(toString({column}), [${{place:raw}}], [${{{name}:raw}}], {other})"

def provider_colors(items):
    seen, rules = set(), []
    for _, provider, detail in items:
        rules.append(color(label(provider, detail), COLORS[provider], *([DASH] if provider in seen else []))); seen.add(provider)
    return rules

SECONDS = {"unit": "s", "decimals": 1}
MILLIS = {"unit": "ms", "decimals": 0}
def barred(shade, **more): return {"custom.cellOptions": {"type": "gauge", "mode": "basic", "valueDisplayMode": "text"}, "color": {"mode": "fixed", "fixedColor": shade}, "min": 0, **more}
def warn(at, bad): return {"thresholds": {"mode": "absolute", "steps": [{"color": "text", "value": None}, {"color": "orange", "value": at}, {"color": "red", "value": bad}]}, "custom.cellOptions": {"type": "color-text"}}


# ---- The same change at each provider
b = Board("adp-providers", "Providers compared", "How long the same change takes at each provider until it is everywhere.", "now-2d")
for title, items in CHANGES:
    b.row(title)
    name = named("job_name", [(j, label(p, d)) for j, p, d in items]); jobs = among(j for j, _, _ in items)
    b.lines("Until 80% of the locations have it", "Median per half hour or more. The scale grows tenfold with each step.",
            [sql(f"""SELECT $__timeInterval(run_time) AS time, {name} AS line, quantile(0.5)(run_length) / 1000 AS seconds FROM job_runs
                     WHERE $__timeFilter(run_time) AND job_name IN {jobs} AND run_status = 'Deployed' GROUP BY time, line ORDER BY time""")],
            14, 9, overrides=provider_colors(items), log=True)
    b.table("In the whole time range", "Failed: runs that didn't reach enough locations, or whose change the provider refused.",
            sql(f"""SELECT {name} AS Provider, quantileIf(0.5)(run_length, run_status = 'Deployed') / 1000 AS Median, quantileIf(0.95)(run_length, run_status = 'Deployed') / 1000 AS `95 of 100`,
                    count() AS Runs, countIf(run_status IN ('Errored', 'API_Error')) AS Failed FROM job_runs WHERE $__timeFilter(run_time) AND job_name IN {jobs} GROUP BY Provider ORDER BY Median""", True),
            10, 9, {"Provider": {"custom.width": 170}, "Median": SECONDS, "95 of 100": SECONDS, "Failed": warn(1, 10)})
b.save()


# ---- Performance tests
b = Board("adp-performance", "Performance", "Response times of tests that ask each provider for the same thing. Medians over all places where a test runs, and those differ: only compare close to each other with care.", "now-2d")
for title, text, items in TESTS:
    b.row(title)
    name = named("job_name", [(j, label(p, d)) for j, p, d in items]); jobs = among(j for j, _, _ in items)
    b.lines("Response time", text + " Median per half hour or more.",
            [sql(f"""SELECT toStartOfInterval(average_time, INTERVAL greatest(30, intDiv($__interval_s, 60)) MINUTE) AS time, {name} AS line, quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_response_latency)[1] AS ms
                     FROM job_runs_locations_perf_30m WHERE $__timeFilter(average_time) AND job_name IN {jobs} GROUP BY time, line ORDER BY time""")],
            14, 9, "ms", provider_colors(items))
    b.table("In the whole time range", "Places: how many of our locations run this test.",
            sql(f"""SELECT {name} AS Test, quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_response_latency)[1] AS Median, quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_response_latency)[2] AS `90 of 100`,
                    quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_response_latency)[3] AS `99 of 100`, uniqExact(location_name) AS Places FROM job_runs_locations_perf_30m
                    WHERE $__timeFilter(average_time) AND job_name IN {jobs} GROUP BY Test ORDER BY Median""", True),
            10, 9, {"Test": {"custom.width": 170}, "Median": MILLIS, "90 of 100": MILLIS, "99 of 100": MILLIS})
b.save()


# ---- Places
def job_list(table, status): return f"SELECT DISTINCT job_name FROM {table} WHERE run_time BETWEEN now() - 7200 AND now() AND run_status = '{status}' ORDER BY job_name"
b = Board("adp-places", "Places", "How each of our locations does: how soon it sees a change, how fast it gets an answer, and how often its tests fail.", "now-1d",
          [choice("change", "Change", job_list("job_runs_locations", "Deployed"), "worker"), choice("test", "Performance test", job_list("job_runs_locations_perf", "Success"), "cloudflare-worker-uncached-10kb"),
           choice("one", "One place", 'select "LocationName" as __value, "LocationName" || \' \' || "FriendlyLocationName" as __text from "LocationData" where "Enabled" order by 1', "AMS", POSTGRES),
           *places("place_city", "place_lat", "place_lon")])
def world(title, text, query, unit):
    b.add("geomap", title, text, [sql(query, True)], 12, 12, unit, {"color": {"mode": "continuous-GrYlRd"}},
          options={"view": {"id": "coords", "lat": 22, "lon": 10, "zoom": 1.5, "allLayers": True}, "tooltip": {"mode": "details"},
                   "controls": {"showZoom": True, "mouseWheelZoom": False, "showAttribution": True, "showScale": False, "showMeasure": False, "showDebug": False},
                   "basemap": {"type": "geojson", "name": "Countries", "config": {"src": "public/maps/countries.geojson", "style": {"color": {"fixed": "#4a4f5a"}, "opacity": 0.5, "lineWidth": 1, "size": {"fixed": 1}}}},
                   "layers": [{"type": "markers", "name": "Places", "tooltip": True, "location": {"mode": "coords", "latitude": "lat", "longitude": "lon"},
                               "config": {"showLegend": True, "style": {"size": {"fixed": 7, "min": 2, "max": 15}, "color": {"field": "Median", "fixed": "dark-green"}, "opacity": 0.95,
                                                                        "symbol": {"mode": "fixed", "fixed": "img/icons/marker/circle.svg"}, "lineWidth": 1}}}]})
where = f"""location_name AS Place, {of_places('location_name')} AS City, toFloat64OrZero({of_places('location_name', 'place_lat', "'0'").replace('[${place_lat:raw}]', "splitByChar(',', '${place_lat:raw}')")}) AS lat,
            toFloat64OrZero({of_places('location_name', 'place_lon', "'0'").replace('[${place_lon:raw}]', "splitByChar(',', '${place_lon:raw}')")}) AS lon"""
world("$change: until the change arrives", "Median per place in the time range.", f"""SELECT {where}, quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_run_length)[1] / 1000 AS Median FROM job_runs_locations_30m
      WHERE $__timeFilter(average_time) AND job_name = '$change' GROUP BY location_name HAVING City != ''""", "s")
world("$test: response time", "Median per place in the time range. Only places that run this test.", f"""SELECT {where}, quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_response_latency)[1] AS Median FROM job_runs_locations_perf_30m
      WHERE $__timeFilter(average_time) AND job_name = '$test' GROUP BY location_name HAVING City != ''""", "ms")
b.table("Every place", "Failed: checks that got no usable answer, of all changes and of all performance tests.",
        sql(f"""SELECT a.location_name AS Place, {of_places('a.location_name')} AS City, any(d.m) AS `Change arrives`, any(p.m) AS `Response time`, sum(c) AS `Checks of changes`, sum(cf) AS `Failed`, sum(t) AS `Performance checks`, sum(tf) AS `Failed ` FROM (
                SELECT location_name, count() AS c, countIf(outcome != 'deployed') AS cf, 0 AS t, 0 AS tf FROM job_runs_locations WHERE $__timeFilter(run_time) AND run_status IN ('Deployed', 'Errored') GROUP BY location_name
                UNION ALL SELECT location_name, 0, 0, count(), countIf(outcome != 'deployed') FROM job_runs_locations_perf WHERE $__timeFilter(run_time) GROUP BY location_name) AS a
                LEFT JOIN (SELECT location_name, quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_run_length)[1] / 1000 AS m FROM job_runs_locations_30m WHERE $__timeFilter(average_time) AND job_name = '$change' GROUP BY location_name) AS d ON d.location_name = a.location_name
                LEFT JOIN (SELECT location_name, quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_response_latency)[1] AS m FROM job_runs_locations_perf_30m WHERE $__timeFilter(average_time) AND job_name = '$test' GROUP BY location_name) AS p ON p.location_name = a.location_name
                GROUP BY a.location_name ORDER BY `Failed` + `Failed ` DESC""", True), 24, 13,
        {"Change arrives": SECONDS, "Response time": MILLIS, "Failed": warn(20, 100), "Failed ": warn(50, 200), "Place": {"custom.width": 70}, "City": {"custom.width": 260}})
b.row("One place: $one")
b.lines("$change: until the change arrives", "Median per half hour or more, next to the median of all places.",
        [sql("""SELECT toStartOfInterval(average_time, INTERVAL greatest(30, intDiv($__interval_s, 60)) MINUTE) AS time, arrayJoin(if(location_name = '$one', ['$one', 'All places'], ['All places'])) AS line,
                quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_run_length)[1] / 1000 AS seconds FROM job_runs_locations_30m WHERE $__timeFilter(average_time) AND job_name = '$change' GROUP BY time, line ORDER BY time""")],
        12, 9, overrides=[color("All places", "#7d8597"), color("[A-Z]{3}", "#3987e5")])
b.lines("$test: response time", "Median and the slow end (99 of 100 are faster) per half hour or more.",
        [sql("""SELECT toStartOfInterval(average_time, INTERVAL greatest(30, intDiv($__interval_s, 60)) MINUTE) AS time, quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_response_latency)[1] AS Median,
                quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_response_latency)[3] AS `99 of 100` FROM job_runs_locations_perf_30m WHERE $__timeFilter(average_time) AND job_name = '$test' AND location_name = '$one' GROUP BY time ORDER BY time""")],
        12, 9, "ms", name=None, overrides=[color("Median", "#3987e5"), color("99 of 100", "#7d8597")])
b.table("$one: every change", "Behind: how much later than the middle of all places. Far places are always a little later.",
        sql("""SELECT job_name AS Change, quantilesBFloat16MergeIf(0.5, 0.9, 0.99)(quan_run_length, location_name = '$one')[1] / 1000 AS Here, quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_run_length)[1] / 1000 AS `All places`, Here - `All places` AS Behind
               FROM job_runs_locations_30m WHERE $__timeFilter(average_time) GROUP BY job_name HAVING Here > 0 ORDER BY Behind DESC""", True), 12, 12, {"Here": SECONDS, "All places": SECONDS, "Behind": SECONDS, "Change": {"custom.width": 200}})
b.table("$one: failed checks", "What failed here in the time range.",
        columns={"Test": {"custom.width": 230}, "What": {"custom.width": 155}, "Times": {"custom.width": 60}, "Last": {"custom.width": 155}}, target=
        sql(f"""SELECT job_name AS Test, {named('outcome', [(k, v[0]) for k, v in OUTCOMES.items()])} AS What, toString(failure_reason) AS Reason, count() AS Times, max(run_time) AS Last FROM (
                SELECT job_name, outcome, failure_reason, run_time FROM job_runs_locations WHERE $__timeFilter(run_time) AND location_name = '$one' AND outcome != 'deployed' AND run_status = 'Errored'
                UNION ALL SELECT job_name, outcome, failure_reason, run_time FROM job_runs_locations_perf WHERE $__timeFilter(run_time) AND location_name = '$one' AND outcome != 'deployed')
                GROUP BY Test, What, Reason ORDER BY Times DESC LIMIT 200""", True), w=12, h=12, noValue="Nothing failed")
b.save()


# ---- Where Cloudflare answers from
worker = "cloudflare-worker-uncached-10kb"
plan = named("job_name", [(worker + end, name) for name, end in PLANS]); plan_jobs = among(worker + end for _, end in PLANS)
home = of_places("location_name", "place_continent"); center = "transform(toString(location_id), [${center:raw}], [${center_continent:raw}], '')"; code = "transform(toString(location_id), [${center:raw}], [${center_code:raw}], '')"
known = f"{home} != '' AND {center} != ''"
b = Board("adp-routing", "Routing", "Which Cloudflare data center answers each location, by plan. The same Worker on zones of every plan.", "now-2d",
          [{"name": "plan", "label": "Plan", "type": "custom", "query": ",".join(f"{n} : {worker + e}" for n, e in PLANS), "current": {"text": "Free", "value": worker + "-free-plan"}, "multi": False, "includeAll": False,
            "options": [{"text": n, "value": worker + e, "selected": n == "Free"} for n, e in PLANS]},
           choice("one", "One place", 'select "LocationName" as __value, "LocationName" || \' \' || "FriendlyLocationName" as __text from "LocationData" where "Enabled" order by 1', "FRA", POSTGRES),
           *places("place_city", "place_continent"), *data_centers()])
regions = "job_runs_locations_perf_regions_mv_30_mins"; bucket = "toStartOfInterval(average_time, INTERVAL greatest(30, intDiv($__interval_s, 60)) MINUTE) AS time"
b.lines("Answered from another continent, by plan", "Share of all requests.",
        [sql(f"SELECT {bucket}, {plan} AS line, countMergeIf(event_count, {center} != {home}) / countMerge(event_count) AS share FROM {regions} WHERE $__timeFilter(average_time) AND job_name IN {plan_jobs} AND {known} GROUP BY time, line ORDER BY time")],
        12, 9, "percentunit", [color(n, c) for n, c in PLAN_COLORS.items()])
continents = [("EU", "Europe", "#3987e5"), ("NA", "North America", "#e0812b"), ("AS", "Asia", "#d4b52e"), ("SA", "South America", "#35a667"), ("OC", "Oceania", "#4fb8d8"), ("AF", "Africa", "#e0524f"), ("ME", "Middle East", "#c45fb0")]
b.lines("Answered from another continent, by where we ask from", "Share of the requests on the chosen plan.",
        [sql(f"SELECT {bucket}, {named(home, [(k, n) for k, n, _ in continents])} AS line, countMergeIf(event_count, {center} != {home}) / countMerge(event_count) AS share FROM {regions} WHERE $__timeFilter(average_time) AND job_name = '$plan' AND {known} GROUP BY time, line ORDER BY time")],
        12, 9, "percentunit", [color(n, c) for _, n, c in continents])
b.table("Every place on the chosen plan", "Other continent: share of requests answered from another continent. Data centers: those with at least 1% of the requests, most used first.",
        sql(f"""SELECT Place, City, sumIf(n, c != h) / sum(n) AS `Other continent`, max(n) / sum(n) AS `Most used`, arrayStringConcat(arrayMap(x -> x.2 || ' ' || toString(round(100 * x.1 / total)) || '%', arrayFilter(x -> x.1 >= 0.01 * total, arrayReverseSort(groupArray((n, k))))), ', ') AS `Data centers`, any(all_n) AS total FROM (
                SELECT location_name AS Place, {of_places('location_name')} AS City, {home} AS h, {center} AS c, {code} AS k, countMerge(event_count) AS n, sum(n) OVER (PARTITION BY Place) AS all_n FROM {regions}
                WHERE $__timeFilter(average_time) AND job_name = '$plan' AND {known} GROUP BY Place, City, h, c, k) GROUP BY Place, City ORDER BY `Other continent` DESC, `Most used`""", True), 24, 14,
        {"Other continent": {"unit": "percentunit", "decimals": 0, "custom.width": 140, **warn(0.05, 0.5)}, "Most used": {"unit": "percentunit", "decimals": 0, "custom.width": 110}, "Place": {"custom.width": 70}, "City": {"custom.width": 260}},
        transformations=[{"id": "organize", "options": {"excludeByName": {"total": True}, "indexByName": {}, "renameByName": {}}}])
b.row("One place: $one")
b.add("state-timeline", "The data center that answers most often, by plan", "The color is the continent it is on, the same as in the chart at the top right.",
      [sql(f"SELECT {bucket}, {plan} AS line, argMax(k, n) AS center FROM (SELECT average_time, job_name, {code} || ' ' || {center} AS k, countMerge(event_count) AS n FROM {regions} WHERE $__timeFilter(average_time) AND job_name IN {plan_jobs} AND location_name = '$one' AND {known} GROUP BY average_time, job_name, k) GROUP BY time, line ORDER BY indexOf({listed(n for n, _ in PLANS)}, line), time", True)],
      24, 9, None, {"displayName": "${__field.labels.line}", "custom": {"fillOpacity": 70, "lineWidth": 0},
                    "mappings": [{"type": "regex", "options": {"pattern": f"/^(\\S+) {k}$/", "result": {"text": "$1", "color": c, "index": i}}} for i, (k, _, c) in enumerate(continents)]}, options={"mergeValues": True, "showValue": "auto", "alignValue": "left", "rowHeight": 0.85, "legend": {"showLegend": False}, "tooltip": {"mode": "single"}}, interval="30m",
      transformations=[{"id": "partitionByValues", "options": {"fields": ["line"], "keepFields": False, "naming": {"asLabels": True}}}])
b.lines("Response time by plan", "Median per half hour or more.",
        [sql(f"SELECT {bucket}, {plan} AS line, quantilesBFloat16Merge(0.5, 0.9, 0.99)(quan_response_latency)[1] AS ms FROM job_runs_locations_perf_30m WHERE $__timeFilter(average_time) AND job_name IN {plan_jobs} AND location_name = '$one' GROUP BY time, line ORDER BY time")],
        24, 9, "ms", [color(n, c) for n, c in PLAN_COLORS.items()])
b.save()


# ---- What failed
what = named("outcome", [(k, v[0]) for k, v in OUTCOMES.items()]); what_colors = [color(n, c) for n, c in OUTCOMES.values()]
failed = "outcome NOT IN ('deployed', '') AND run_status IN ('Errored', 'Failure', 'API_Error')"
b = Board("adp-failures", "Failures", "Which tests failed, where, and why.", "now-1d", places("place_city"))
red = [{"color": "green", "value": None}, {"color": "orange", "value": 0.005}, {"color": "red", "value": 0.02}]
for title, table in (("Checks of changes that failed", "job_runs_locations"), ("Performance checks that failed", "job_runs_locations_perf"), ("Workers AI checks that failed", "job_runs_locations_ai")):
    b.stat(title, "Share of all checks in the time range.", sql(f"SELECT countIf({failed}) / count() AS share FROM {table} WHERE $__timeFilter(run_time)", True), 6, 4, "percentunit", red, decimals=2)
b.stat("Changes that failed as a whole", "Runs that didn't reach enough locations, or whose change the provider refused.", sql("SELECT countIf(run_status IN ('Errored', 'API_Error')) AS runs FROM job_runs WHERE $__timeFilter(run_time)", True), 6, 4, "short", [{"color": "green", "value": None}, {"color": "orange", "value": 20}])
for title, table in (("Failed checks of changes", "job_runs_locations"), ("Failed performance checks", "job_runs_locations_perf")):
    b.lines(title, "By what went wrong. \"Worker didn't answer\" is on our side, the others are between the location and the provider.",
            [sql(f"SELECT $__timeInterval(run_time) AS time, {what} AS line, count() AS checks FROM {table} WHERE $__timeFilter(run_time) AND {failed} GROUP BY time, line ORDER BY time")], 12, 9, "short", what_colors, bars=True, width="10m")
b.add("status-history", "Failed performance checks per place", "The 25 places with the most. Dark: none. A row lights up when one place has trouble, a column when one provider has.",
      [sql(f"""SELECT toStartOfInterval(run_time, INTERVAL greatest(15, intDiv($__interval_s, 60)) MINUTE) AS time, location_name AS line, count() AS checks FROM job_runs_locations_perf WHERE $__timeFilter(run_time) AND {failed}
               AND location_name IN (SELECT location_name FROM job_runs_locations_perf WHERE $__timeFilter(run_time) AND {failed} GROUP BY location_name ORDER BY count() DESC LIMIT 25) GROUP BY time, line ORDER BY time, line""")],
      24, 15, "short", {"displayName": "${__field.labels.line}", "color": {"mode": "thresholds"}, "custom": {"fillOpacity": 90, "lineWidth": 0},
                        "thresholds": {"mode": "absolute", "steps": [{"color": "#5a4a1e", "value": None}, {"color": "#a37a1f", "value": 3}, {"color": "#e0812b", "value": 10}, {"color": "#e0524f", "value": 30}]}},
      options={"rowHeight": 0.9, "colWidth": 0.95, "showValue": "never", "legend": {"displayMode": "list", "placement": "bottom", "showLegend": True}, "tooltip": {"mode": "single"}}, interval="15m")
both = f"(SELECT job_name, location_name, outcome, failure_reason, run_status, run_time FROM job_runs_locations WHERE $__timeFilter(run_time) UNION ALL SELECT job_name, location_name, outcome, failure_reason, run_status, run_time FROM job_runs_locations_perf WHERE $__timeFilter(run_time))"
SHARE = {"unit": "percentunit", "decimals": 2}
b.table("By test", "The usual reason is the most frequent one.", sql(f"SELECT job_name AS Test, countIf({failed}) AS Failed, Failed / count() AS Share, uniqExactIf(location_name, {failed}) AS Places, topKIf(1)({what}, {failed})[1] AS `Usual reason` FROM {both} GROUP BY Test HAVING Failed > 0 ORDER BY Failed DESC LIMIT 200", True), 12, 13, {"Share": {**SHARE, "custom.width": 80}, "Test": {"custom.width": 330}, "Failed": {"custom.width": 70}, "Places": {"custom.width": 70}})
b.table("By place", "Tests: how many different tests failed there.", sql(f"SELECT location_name AS Place, {of_places('location_name')} AS City, countIf({failed}) AS Failed, Failed / count() AS Share, uniqExactIf(job_name, {failed}) AS Tests, topKIf(1)({what}, {failed})[1] AS `Usual reason` FROM {both} GROUP BY Place HAVING Failed > 0 ORDER BY Failed DESC", True), 12, 13, {"Share": {**SHARE, "custom.width": 80}, "Place": {"custom.width": 70}, "City": {"custom.width": 240}, "Failed": {"custom.width": 70}, "Tests": {"custom.width": 70}})
b.table("What the providers answered", "Errors with their text, from the performance tests, the changes and Workers AI. The same text counts once per test.",
        sql("""SELECT job_name AS Test, error_type AS Kind, substring(any(error_description), 1, 300) AS Text, count() AS Times, max(run_time) AS Last FROM (SELECT job_name, error_type, error_description, error_hash, run_time FROM api_errors_perf WHERE $__timeFilter(run_time)
               UNION ALL SELECT job_name, error_type, error_description, error_hash, run_time FROM api_errors WHERE $__timeFilter(run_time) UNION ALL SELECT job_name, error_type, error_description, error_hash, run_time FROM api_errors_ai WHERE $__timeFilter(run_time))
               GROUP BY Test, Kind, error_hash ORDER BY Times DESC LIMIT 200""", True), 24, 12, {"Test": {"custom.width": 330}, "Kind": {"custom.width": 170}, "Times": {"custom.width": 80}, "Last": {"custom.width": 180}})
b.save()


# ---- Workers AI
speed = "run_length / (average_binding_response_latency / 1000)"; writes = "run_status = 'Success' AND run_length > 1 AND average_binding_response_latency > 0"
b = Board("adp-ai", "Workers AI", "How fast each model answers, and how often it doesn't.", "now-1d",
          [choice("model", "Models in the charts", "SELECT job_name FROM job_runs_ai WHERE run_time BETWEEN now() - 7200 AND now() AND run_length > 1 GROUP BY job_name ORDER BY avg(run_length / greatest(average_binding_response_latency, 1)) DESC", [], multi=True)])
b.board["templating"]["list"][0].update(includeAll=True, current={"text": ["All"], "value": ["$__all"]})
b.lines("Tokens a second", "Median per half hour or more. Only models that write text.",
        [sql(f"SELECT $__timeInterval(run_time) AS time, job_name AS line, quantile(0.5)({speed}) AS tokens FROM job_runs_ai WHERE $__timeFilter(run_time) AND {writes} AND job_name IN (${{model:singlequote}}) GROUP BY time, line ORDER BY time")], 12, 11, "short", decimals=0)
b.lines("Response time", "Median per half hour or more.",
        [sql("SELECT $__timeInterval(run_time) AS time, job_name AS line, quantile(0.5)(average_response_latency) AS ms FROM job_runs_ai WHERE $__timeFilter(run_time) AND run_status = 'Success' AND job_name IN (${model:singlequote}) GROUP BY time, line ORDER BY time")], 12, 11, "ms", log=True)
b.table("Every model", "Tokens are empty for models that don't write text. Failed: checks without a usable answer, timeouts included.",
        sql(f"""SELECT a.job_name AS Model, a.speed AS `Tokens a second`, a.tokens AS Tokens, a.ms AS `Response time`, a.slow AS `95 of 100`, l.checks AS Checks, l.failed AS Failed, l.failed / l.checks AS Share FROM (
                SELECT job_name, if(countIf({writes}) > 0, quantileIf(0.5)({speed}, {writes}), NULL) AS speed, if(countIf({writes}) > 0, quantileIf(0.5)(run_length, {writes}), NULL) AS tokens, quantileIf(0.5)(average_response_latency, run_status = 'Success') AS ms,
                quantileIf(0.95)(average_response_latency, run_status = 'Success') AS slow FROM job_runs_ai WHERE $__timeFilter(run_time) GROUP BY job_name) AS a
                LEFT JOIN (SELECT job_name, count() AS checks, countIf(outcome != 'deployed') AS failed FROM job_runs_locations_ai WHERE $__timeFilter(run_time) GROUP BY job_name) AS l ON l.job_name = a.job_name ORDER BY `Tokens a second` DESC NULLS LAST""", True),
        24, 18, {"Tokens a second": {"decimals": 0}, "Tokens": {"decimals": 0}, "Response time": {"unit": "ms", "decimals": 1}, "95 of 100": {"unit": "ms", "decimals": 1}, "Failed": warn(10, 100), "Share": SHARE, "Model": {"custom.width": 420}})
b.lines("Failed checks", "The eight models with the most.", [sql("SELECT $__timeInterval(run_time) AS time, job_name AS line, count() AS checks FROM job_runs_locations_ai WHERE $__timeFilter(run_time) AND outcome != 'deployed' AND job_name IN (SELECT job_name FROM job_runs_locations_ai WHERE $__timeFilter(run_time) AND outcome != 'deployed' GROUP BY job_name ORDER BY count() DESC LIMIT 8) GROUP BY time, line ORDER BY time")], 24, 9, "short", bars=True, width="10m")
b.save()


# ---- The workers, and how much they ask of each provider
HOSTS = [("Cloudflare", r".*(cloudflare\\.com|chaika\\.me|chaika\\.dev|r2\\.cloudflarestorage\\.com|948451\\.xyz|as205398\\.net|tobrien\\.me|chk\\.cx)"), ("Bunny", r".*(bunny\\.net|b-cdn\\.net|bunny\\.run|bunnycdn\\.com|\\.bunny(-cached)?\\.chaika\\.me)"),
         ("AWS", r".*(awsdns-.*|cloudfront\\.net|on\\.aws|amazonaws\\.com|\\.aws\\.delay\\.chaika\\.me)"), ("Google", r".*(googledomains\\.com|run\\.app|web\\.app|googleapis\\.com|\\.gcp\\.delay\\.chaika\\.me)"),
         ("Azure", r".*(azurefd\\.net|azure-dns\\.com|azurecontainerapps\\.io|windows\\.net)"), ("Fastly", r".*(fastly\\.net|fastlystorage\\.app)|fastlyedge.*"), ("Vercel", r".*(vercel\\.app|vercel-dns\\.com)"), ("Vultr", r".*vultr\\.com")]
OURS = r".*\\.bunny(-cached)?\\.chaika\\.me|.*\\.(aws|gcp)\\.delay\\.chaika\\.me|fastlyedge.*"
def hosts(name, more=""): return '{host=~"%s"%s%s}' % (dict(HOSTS)[name], ', host!~"%s"' % OURS if name == "Cloudflare" else "", more)
def each(query, legend="{name}"): return [metric(query.replace("HOSTS", hosts(n)), legend.format(name=n), ref=chr(65 + i)) for i, (n, _) in enumerate(HOSTS)]
place = "* on (instance) group_left (location) (max by (instance, location) (adp_worker_build_info))"
vercel = 'sum(rate(adp_worker_host_requests_total{host=~".*-tests.vercel.app"}[1d])) * 86400 * 30'
b = Board("adp-workers", "Workers", "The workers at our locations, and how much they ask of each provider.", "now-6h", refresh="1m")
b.stat("Workers running", "Answered the last time we asked for their numbers.", metric('sum(up{job="adp-worker"})', instant=True), 4, steps=[{"color": "red", "value": None}, {"color": "orange", "value": 60}, {"color": "green", "value": 63}])
b.stat("Versions", "1 when every worker runs the same version.", metric("count(count by (version) (adp_worker_build_info))", instant=True), 4, steps=[{"color": "green", "value": None}, {"color": "orange", "value": 2}])
b.stat("Requests a second", "To all providers together, DNS questions included.", metric("sum(rate(adp_worker_requests_total[5m]))", instant=True), 4, decimals=0)
b.stat("Timed out, last hour", "Requests without an answer in time.", metric('sum(increase(adp_worker_requests_total{outcome="timeout"}[1h]))', instant=True), 4, decimals=0, steps=[{"color": "green", "value": None}, {"color": "orange", "value": 500}, {"color": "red", "value": 5000}])
b.stat("Vercel a month", "Requests in 30 days at the pace of the last day. The free plan allows 1 million a month, and past that Vercel pauses the whole account.", metric(vercel, instant=True), 4, decimals=0, steps=[{"color": "green", "value": None}, {"color": "orange", "value": 850000}, {"color": "red", "value": 950000}])
b.stat("Lost NATS, last hour", "Workers that had to connect to NATS again.", metric("count(sum by (instance) (increase(adp_worker_nats_reconnects_total[1h])) > 0) or vector(0)", instant=True), 4, decimals=0, steps=[{"color": "green", "value": None}, {"color": "orange", "value": 5}])
provider_lines = [color(n, COLORS[n]) for n, _ in HOSTS]
b.lines("Requests a minute, by provider", "What the providers count and some of them bill.", each("sum(rate(adp_worker_host_requests_totalHOSTS[10m])) * 60"), 12, 10, "short", provider_lines, name=None, width="1m", log=True)
b.lines("Average time per request, by provider", "Every kind of test together, so a line says when something changed, not who is faster.",
        each("sum(rate(adp_worker_host_request_duration_seconds_sumHOSTS[10m])) / sum(rate(adp_worker_host_request_duration_seconds_countHOSTS[10m]))"), 12, 10, "s", provider_lines, name=None, width="1m")
b.lines("Requests without a usable answer, by provider", "Share of the requests.",
        [metric("sum(rate(adp_worker_host_requests_total%s[10m])) / sum(rate(adp_worker_host_requests_total%s[10m]))" % (hosts(n, ', outcome!="ok"'), hosts(n)), n, chr(65 + i)) for i, (n, _) in enumerate(HOSTS)], 12, 10, "percentunit", provider_lines, name=None, width="1m")
b.lines("Requests that needed another try, by provider", "Per minute.", each("sum(rate(adp_worker_host_retries_totalHOSTS[10m])) * 60"), 12, 10, "short", provider_lines, name=None, width="1m")
columns = [("Requests", "sum by (instance) (increase(adp_worker_requests_total[$__range]))"), ("Timed out", 'sum by (instance) (increase(adp_worker_requests_total{outcome="timeout"}[$__range]))'),
           ("Needed another try", "sum by (instance) (increase(adp_worker_retries_total[$__range]))"), ("DNS tries without an answer", "sum by (instance) (increase(adp_worker_dns_tries_unanswered_total[$__range]))"),
           ("Reconnected", "sum by (instance) (increase(adp_worker_nats_reconnects_total[$__range]))")]
b.table("Every worker", "In the time range.", [metric(f"max by (location) ({q} {place})", ref=chr(65 + i), instant=True, table=True) for i, (_, q) in enumerate(columns)], 24, 14,
        {**{n: {"decimals": 0, "unit": "short"} for n, _ in columns}, "Timed out": {"decimals": 0, **warn(50, 500)}, "DNS tries without an answer": {"decimals": 0, **warn(200, 2000)}}, ("Timed out", True),
        transformations=[{"id": "joinByField", "options": {"byField": "location", "mode": "outer"}},
                         {"id": "organize", "options": {"excludeByName": {"Time": True, **{f"Time {i}": True for i in range(1, 6)}}, "indexByName": {}, "renameByName": {"location": "Place", **{f"Value #{chr(65 + i)}": n for i, (n, _) in enumerate(columns)}}}}])
b.save()
