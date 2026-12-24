// GET /api/overview/{delay|ai} -> fleet summary for the listing pages.
//
// Unlike /api/compare this takes no spec: the queries are fixed, so the answer
// is the same for every visitor and can sit in the edge cache. Without that,
// every page view of /delay or /ai would fan out to ClickHouse.

import type { APIRoute } from "astro";
import { PROPAGATION_DELAY_JOBS, groupJobs } from "../../../data/jobCategories";
import { buildOverview, isOverviewKind, type OverviewContext, type OverviewKind } from "../../../lib/compare/overview";
import { graphqlEndpoint, json } from "../../../lib/compare/runtime";
import { DELAY_TYPE } from "../../../lib/provider";
import type { Job } from "../../../../models/cloudflare/job";

export const prerender = false;

const API_BASE = "https://delay.cloudflare.chaika.me";
const CACHE_SECONDS = 300;

async function restData<T>(path: string): Promise<T[]> {
  const resp = await fetch(`${API_BASE}${path}`);
  if (!resp.ok) throw new Error(`${path} returned HTTP ${resp.status}`);
  return ((await resp.json()).data ?? []) as T[];
}

async function context(kind: OverviewKind): Promise<OverviewContext> {
  // AI needs no job filter: a 7-day window only returns models that ran in
  // it, which is the same "active" rule the /ai page applies.
  const jobs = kind === "delay" ? await restData<Job>(`/v2/jobs/type/${DELAY_TYPE}`) : null;
  const listed = jobs && groupJobs(jobs, "delay").flatMap((g) => g.jobs.map((j) => j.internalJobName));
  return {
    jobs: listed,
    // Every job keeps its own row, but only true propagation jobs are pooled:
    // cron cadence or logpush lag in a "fleet propagation" median is nonsense.
    aggregateJobs: listed && listed.filter((n) => PROPAGATION_DELAY_JOBS.has(n)),
  };
}

function edgeCache(): Cache | null {
  try {
    return (globalThis as any).caches?.default ?? null;
  } catch {
    return null;
  }
}

export const GET: APIRoute = async ({ params, request }) => {
  const kind = params.kind;
  if (!isOverviewKind(kind)) return json({ error: "unknown overview" }, 404);

  const cache = edgeCache();
  const cacheKey = new Request(new URL(`/api/overview/${kind}`, request.url).toString());
  const hit = await cache?.match(cacheKey).catch(() => undefined);
  if (hit) return hit;

  let endpoint: string;
  try {
    endpoint = graphqlEndpoint();
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "not configured" }, 503);
  }

  try {
    const payload = await buildOverview(kind, await context(kind), endpoint);
    const resp = json(payload);
    resp.headers.set("cache-control", `public, max-age=60, s-maxage=${CACHE_SECONDS}`);
    // Partial answers (the daily or weekly query failed) are still worth showing, but
    // not worth pinning for five minutes.
    if (cache && !payload.partial) {
      await cache.put(cacheKey, resp.clone()).catch(() => undefined);
    }
    return resp;
  } catch (err) {
    console.error("overview: query failed", JSON.stringify({ kind, error: err instanceof Error ? err.message : String(err) }));
    return json({ error: err instanceof Error ? err.message : "query failed" }, 502);
  }
};
