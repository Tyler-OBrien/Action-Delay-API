// GET /api/routing-live -> the last 15 one-minute buckets for every routing plan: per
// minute off-continent / slowed shares, which locations are rerouted right now and
// since when, and last-5-minute shares for the matrix. A minute's probes are written
// together when its run ends (~45-65 s in); answers are edge-cached for 10 seconds.

import type { APIRoute } from "astro";
import { graphqlEndpoint, json } from "../../lib/compare/runtime";
import { LIVE_MINUTES, ROUTING_PLANS, liveSnapshot, queryPlansServedFrom } from "../../lib/servedFrom";
import { edgeCache, loadPlaces } from "../../lib/servedFromServer";

export const prerender = false;

const MINUTE = 60 * 1000;
const CACHE_SNAP = 10 * 1000;

export const GET: APIRoute = async ({ request }) => {
  const now = Date.now();
  const cache = edgeCache();
  const cacheKey = new Request(new URL(`/api/routing-live?t=${Math.floor(now / CACHE_SNAP)}`, request.url).toString());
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

  // A couple of spare minutes: the newest complete bucket is usually 1-2 minutes old.
  const to = Math.ceil(now / MINUTE) * MINUTE;
  const from = to - (LIVE_MINUTES + 3) * MINUTE;
  const raw = await queryPlansServedFrom(endpoint, ROUTING_PLANS, { from, to, maxPoints: LIVE_MINUTES + 3 });
  if (!raw) return json({ error: "no data" }, 502);

  const locationContinents = Object.fromEntries(places.locations.map((l) => [l.locationName, l.friendlyRegionName ?? null]));
  const snapshot = liveSnapshot(raw, {
    coloIdToIATA: places.coloIdToIATA,
    coloByIATA: places.coloByIATA,
    locationByName: places.locationByName,
    locationContinents,
  }, now);

  const resp = json({
    ...snapshot,
    labels: Object.fromEntries(ROUTING_PLANS.map((p) => [p.key, p.label])),
    locationContinents,
    locationNames: Object.fromEntries(places.locations.map((l) => [l.locationName, l.friendlyLocationName ?? l.locationName])),
  });
  resp.headers.set("cache-control", "public, max-age=5, s-maxage=10");
  if (cache && snapshot.newest) await cache.put(cacheKey, resp.clone()).catch(() => undefined);
  return resp;
};
