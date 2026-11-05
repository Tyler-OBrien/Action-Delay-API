// GET /api/routing-timeline?from=&to= -> for every routing plan, the share of requests served
// from another continent per time bucket (about 48 over the window), for North America, Europe
// and everywhere else: the range views' version of Live's per-minute strips. Windows are clamped
// and snapped like /api/routing-summary, and edge-cached the same way (5 minutes; an hour past
// 3 days). One root per plan, since six plans at once pass adp-proxy's row cap: ~10 s at 30 days.

import type { APIRoute } from "astro";
import { graphqlEndpoint, json } from "../../lib/compare/runtime";
import { ROUTING_PLANS, clampWindow, continentOf, crossByBucket, queryPlansServedFrom, windowCacheSeconds } from "../../lib/servedFrom";
import { edgeCache, loadPlaces, msParam } from "../../lib/servedFromServer";

export const prerender = false;

const BUCKETS = 48;

export const GET: APIRoute = async ({ request, url }) => {
  const window = clampWindow(msParam(url.searchParams.get("from")), msParam(url.searchParams.get("to")));

  const cache = edgeCache();
  const cacheKey = new Request(new URL(`/api/routing-timeline?from=${window.from}&to=${window.to}`, request.url).toString());
  const hit = await cache?.match(cacheKey).catch(() => undefined);
  if (hit) return hit;

  let endpoint: string;
  try {
    endpoint = graphqlEndpoint();
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "not configured" }, 503);
  }

  let places;
  try {
    places = await loadPlaces();
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "lookup failed" }, 502);
  }

  const raw = await queryPlansServedFrom(endpoint, ROUTING_PLANS, { from: window.from, to: window.to, maxPoints: BUCKETS, timeoutMs: 25000 });
  if (!raw) return json({ from: window.from, to: window.to, plans: null });

  const coloContinent = new Map<number, string | null>();
  for (const [id, iata] of places.coloIdToIATA) coloContinent.set(id, continentOf(places.coloByIATA.get(iata)?.cfRegionLB));
  // Same continent grouping as /api/routing-summary: the location's friendlyRegionName.
  const locationContinents = Object.fromEntries(places.locations.map((l) => [l.locationName, l.friendlyRegionName ?? null]));

  const plans = Object.fromEntries(ROUTING_PLANS.map((p) => [p.key, crossByBucket(raw[p.key] ?? [], coloContinent, locationContinents)]));
  const resp = json({ from: window.from, to: window.to, plans });
  resp.headers.set("cache-control", `public, max-age=60, s-maxage=${windowCacheSeconds(window)}`);
  if (cache && Object.values(plans).some((p) => p.times.length)) await cache.put(cacheKey, resp.clone()).catch(() => undefined);
  return resp;
};
