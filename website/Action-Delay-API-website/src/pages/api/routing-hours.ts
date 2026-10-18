// GET /api/routing-hours -> for every routing plan, the share of requests served from
// another continent per UTC hour of day, pooled and per probe-location continent, over
// the last 3 days. The window is fixed and snapped to the hour so the edge cache
// (10 minutes) is shared between viewers; the one uncached query takes a few seconds.

import type { APIRoute } from "astro";
import { graphqlEndpoint, json } from "../../lib/compare/runtime";
import { ROUTING_PLANS, continentOf, crossByHour, queryPlansServedFrom } from "../../lib/servedFrom";
import { edgeCache, loadPlaces } from "../../lib/servedFromServer";

export const prerender = false;

const HOUR = 60 * 60 * 1000;
const HOURS = 72;

export const GET: APIRoute = async ({ request }) => {
  const to = Math.ceil(Date.now() / HOUR) * HOUR;
  const from = to - HOURS * HOUR;

  const cache = edgeCache();
  const cacheKey = new Request(new URL(`/api/routing-hours?to=${to}`, request.url).toString());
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

  // One bucket per hour, so each point lands on a single UTC hour of day.
  const raw = await queryPlansServedFrom(endpoint, ROUTING_PLANS, { from, to, maxPoints: HOURS, timeoutMs: 15000 });
  if (!raw) return json({ from, to, plans: null });

  const coloContinent = new Map<number, string | null>();
  for (const [id, iata] of places.coloIdToIATA) coloContinent.set(id, continentOf(places.coloByIATA.get(iata)?.cfRegionLB));
  // Same continent grouping as /api/routing-summary: the location's friendlyRegionName.
  const locationContinents = Object.fromEntries(places.locations.map((l) => [l.locationName, l.friendlyRegionName ?? null]));

  const plans = Object.fromEntries(ROUTING_PLANS.map((p) =>
    [p.key, { label: p.label, ...crossByHour(raw[p.key] ?? [], coloContinent, locationContinents) }]));
  const resp = json({ from, to, plans });
  resp.headers.set("cache-control", "public, max-age=60, s-maxage=600");
  if (cache && Object.values(plans).some((p) => p.all.some((v) => v != null))) await cache.put(cacheKey, resp.clone()).catch(() => undefined);
  return resp;
};
