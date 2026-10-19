// GET /api/job-reliability?kind=ai|perf&job=<name>[&from=&to=] -> how many of a job's
// probes succeeded, overall and per probe location, from adp-proxy's raw aiProbes /
// perfProbes families (the rollup families keep successful runs only, so they can't
// give a rate). Delay jobs aren't served: their probe statuses are deploy states.
//
// The query is fixed; the job name is checked against a strict pattern and passed as
// a JSON string. Windows are capped at 30 days and snapped (see clampWindow), and
// answers are edge-cached for 5 minutes.

import type { APIRoute } from "astro";
import { graphqlEndpoint, json } from "../../lib/compare/runtime";
import { clampWindow } from "../../lib/servedFrom";
import { edgeCache, msParam } from "../../lib/servedFromServer";

export const prerender = false;

const FAMILIES: Record<string, string> = { ai: "aiProbes", perf: "perfProbes" };
const JOB_PATTERN = /^[@A-Za-z0-9._\/-]{1,160}$/;

interface Point { locationName: string | null; runStatus: string | null; count: number }

export const GET: APIRoute = async ({ request, url }) => {
  const kind = url.searchParams.get("kind") ?? "";
  const job = url.searchParams.get("job") ?? "";
  const family = FAMILIES[kind];
  if (!family) return json({ error: "bad kind" }, 400);
  if (!JOB_PATTERN.test(job)) return json({ error: "bad job" }, 400);
  const window = clampWindow(msParam(url.searchParams.get("from")), msParam(url.searchParams.get("to")));

  const cache = edgeCache();
  const cacheKey = new Request(new URL(`/api/job-reliability?kind=${kind}&job=${encodeURIComponent(job)}&from=${window.from}&to=${window.to}`, request.url).toString());
  const hit = await cache?.match(cacheKey).catch(() => undefined);
  if (hit) return hit;

  let endpoint: string;
  try {
    endpoint = graphqlEndpoint();
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "not configured" }, 503);
  }

  const query = `{ p: ${family}(from:${JSON.stringify(new Date(window.from).toISOString())}, to:${JSON.stringify(new Date(window.to).toISOString())}, maxPoints:1, jobName:[${JSON.stringify(job)}]) { points { locationName runStatus count } } }`;
  let points: Point[];
  try {
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ query }),
      signal: AbortSignal.timeout(8000),
    });
    const body = resp.ok ? await resp.json() : null;
    if (!body || body.errors?.length) return json({ error: "query failed" }, 502);
    points = body.data?.p?.points ?? [];
  } catch {
    return json({ error: "query failed" }, 502);
  }

  const locations: Record<string, { ok: number; total: number }> = {};
  const total = { ok: 0, total: 0 };
  for (const p of points) {
    if (!p.count) continue;
    const ok = p.runStatus === "Success" ? p.count : 0;
    total.ok += ok;
    total.total += p.count;
    if (!p.locationName) continue;
    const entry = (locations[p.locationName] ??= { ok: 0, total: 0 });
    entry.ok += ok;
    entry.total += p.count;
  }

  const resp = json({ from: window.from, to: window.to, total, locations });
  resp.headers.set("cache-control", "public, max-age=60, s-maxage=300");
  if (cache && total.total) await cache.put(cacheKey, resp.clone()).catch(() => undefined);
  return resp;
};
