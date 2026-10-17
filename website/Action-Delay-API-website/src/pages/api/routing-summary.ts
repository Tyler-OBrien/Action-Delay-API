// GET /api/routing-summary?from=&to= -> for every routing plan, where each probe
// location was served from (city shares with latency and distance) plus rerouting
// stats judged against each location's best PoP. Windows are clamped to 30 days and
// snapped so the edge cache (5 minutes) is shared between viewers.

import type { APIRoute } from "astro";
import { graphqlEndpoint, json } from "../../lib/compare/runtime";
import {
  ROUTING_PLANS, clampWindow, placeShares, queryPlansServedFrom, rerouteStats, sharesByLocation,
  type PlacedShare,
} from "../../lib/servedFrom";
import { edgeCache, loadPlaces, msParam } from "../../lib/servedFromServer";

export const prerender = false;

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

  const raw = await queryPlansServedFrom(endpoint, ROUTING_PLANS, { from: window.from, to: window.to, maxPoints: 1 });
  if (!raw) return json({ from: window.from, to: window.to, clamped: window.clamped, plans: null });

  const byPlan: Record<string, Map<string, PlacedShare[]>> = {};
  const plans: Record<string, Record<string, ReturnType<typeof placeShares>>> = {};
  for (const plan of ROUTING_PLANS) {
    const byLocation = sharesByLocation(raw[plan.key] ?? [], places.coloIdToIATA);
    const placed = new Map<string, ReturnType<typeof placeShares>>();
    for (const [loc, shares] of byLocation) placed.set(loc, placeShares(shares, places.locationByName.get(loc.toUpperCase()), places.coloByIATA));
    byPlan[plan.key] = placed;
    plans[plan.key] = Object.fromEntries(placed);
  }

  const resp = json({
    from: window.from,
    to: window.to,
    clamped: window.clamped,
    plans,
    stats: rerouteStats(byPlan),
    locationNames: Object.fromEntries(places.locations.map((l) => [l.locationName, l.friendlyLocationName ?? l.locationName])),
  });
  resp.headers.set("cache-control", "public, max-age=60, s-maxage=300");
  if (cache) await cache.put(cacheKey, resp.clone()).catch(() => undefined);
  return resp;
};
