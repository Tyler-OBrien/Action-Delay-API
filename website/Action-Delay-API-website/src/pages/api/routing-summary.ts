// GET /api/routing-summary?from=&to= -> for every routing plan, where each probe
// location was served from (city shares with latency and distance) plus rerouting
// stats judged against each location's best PoP. Windows are clamped to 30 days and
// snapped so the edge cache (5 minutes; an hour past 3 days) is shared between viewers.
//
// It also carries each location's baseline, how often it was rerouted over the 7 days before
// the window (edge-cached for an hour), so the page can tell routine reroutes from new ones.
// null when that query fails; the page then lists every reroute as before.

import type { APIRoute } from "astro";
import { graphqlEndpoint, json } from "../../lib/compare/runtime";
import {
  ROUTING_PLANS, clampWindow, continentStats, windowCacheSeconds, placeShares, queryPlansServedFrom, sharesByLocation,
} from "../../lib/servedFrom";
import { edgeCache, loadPlaces, msParam, routingBaseline } from "../../lib/servedFromServer";

export const prerender = false;

const HOUR = 60 * 60 * 1000;
const BASELINE_DAYS = 7;

export const GET: APIRoute = async ({ request, url }) => {
  const window = clampWindow(msParam(url.searchParams.get("from")), msParam(url.searchParams.get("to")));

  const cache = edgeCache();
  const cacheKey = new Request(new URL(`/api/routing-summary?from=${window.from}&to=${window.to}`, request.url).toString());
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

  // Continents use the same grouping as the region charts: the location's friendlyRegionName.
  const locationContinents = Object.fromEntries(places.locations.map((l) => [l.locationName, l.friendlyRegionName ?? null]));
  const baselineTo = Math.floor(window.from / HOUR) * HOUR;
  const [raw, baseline] = await Promise.all([
    // 30 days takes ~5 s uncached; adp-proxy's own limit is 30 s.
    queryPlansServedFrom(endpoint, ROUTING_PLANS, { from: window.from, to: window.to, maxPoints: 1, timeoutMs: 25000 }),
    routingBaseline(endpoint, places, locationContinents, [{ from: baselineTo - BASELINE_DAYS * 24 * HOUR, to: baselineTo }], request.url, HOUR).catch(() => null),
  ]);
  if (!raw) return json({ from: window.from, to: window.to, clamped: window.clamped, plans: null });

  const plans: Record<string, Record<string, ReturnType<typeof placeShares>>> = {};
  for (const plan of ROUTING_PLANS) {
    const byLocation = sharesByLocation(raw[plan.key] ?? [], places.coloIdToIATA);
    plans[plan.key] = Object.fromEntries([...byLocation].map(([loc, shares]) =>
      [loc, placeShares(shares, places.locationByName.get(loc.toUpperCase()), places.coloByIATA)]));
  }

  const resp = json({
    from: window.from,
    to: window.to,
    clamped: window.clamped,
    plans,
    stats: continentStats(plans, locationContinents),
    baseline,
    baselineDays: BASELINE_DAYS,
    locationContinents,
    locationNames: Object.fromEntries(places.locations.map((l) => [l.locationName, l.friendlyLocationName ?? l.locationName])),
  });
  resp.headers.set("cache-control", `public, max-age=60, s-maxage=${windowCacheSeconds(window)}`);
  if (cache) await cache.put(cacheKey, resp.clone()).catch(() => undefined);
  return resp;
};
