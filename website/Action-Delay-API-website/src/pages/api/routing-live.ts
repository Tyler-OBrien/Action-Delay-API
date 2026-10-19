// GET /api/routing-live -> the last 15 one-minute buckets for every routing plan: per
// minute off-continent / slowed shares, which locations are rerouted right now and
// since when, and last-5-minute shares for the matrix. A minute's probes are written
// together when its run ends (~45-65 s in); answers are edge-cached for 10 seconds.
//
// Each location also carries its baseline: how often it was rerouted over the 24 h ending an
// hour ago (so a current event doesn't count towards its own baseline), to tell routine
// reroutes from new ones. That query is edge-cached for 30 minutes.

import type { APIRoute } from "astro";
import { graphqlEndpoint, json } from "../../lib/compare/runtime";
import {
  LIVE_MINUTES, ROUTING_PLANS, USUAL_OFF_SHARE, liveSnapshot, placeShares, queryPlansServedFrom, sharesByLocation, usualOffShares,
} from "../../lib/servedFrom";
import { edgeCache, loadPlaces, type Places } from "../../lib/servedFromServer";

export const prerender = false;

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const BASELINE_SNAP = 30 * MINUTE;

/** Per plan and location, the share of probes rerouted over the 24 h ending an hour ago. */
async function baseline(endpoint: string, places: Places, locationContinents: Record<string, string | null>, now: number, origin: string): Promise<Record<string, Record<string, number>> | null> {
  const to = Math.floor(now / BASELINE_SNAP) * BASELINE_SNAP - HOUR;
  const from = to - 24 * HOUR;
  const cache = edgeCache();
  const key = new Request(new URL(`/api/routing-live/baseline?to=${to}`, origin).toString());
  const hit = await cache?.match(key).catch(() => undefined);
  if (hit) return hit.json();
  const raw = await queryPlansServedFrom(endpoint, ROUTING_PLANS, { from, to, maxPoints: 1, timeoutMs: 8000 });
  if (!raw) return null;
  const byPlan = Object.fromEntries(ROUTING_PLANS.map((p) => [p.key, Object.fromEntries(
    [...sharesByLocation(raw[p.key] ?? [], places.coloIdToIATA)].map(([loc, shares]) =>
      [loc, placeShares(shares, places.locationByName.get(loc.toUpperCase()), places.coloByIATA)]),
  )]));
  const result = usualOffShares(byPlan, locationContinents);
  if (cache) {
    const resp = json(result);
    resp.headers.set("cache-control", `public, s-maxage=${BASELINE_SNAP / 1000}`);
    await cache.put(key, resp).catch(() => undefined);
  }
  return result;
}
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
  const locationContinents = Object.fromEntries(places.locations.map((l) => [l.locationName, l.friendlyRegionName ?? null]));
  const [raw, usual] = await Promise.all([
    queryPlansServedFrom(endpoint, ROUTING_PLANS, { from, to, maxPoints: LIVE_MINUTES + 3 }),
    baseline(endpoint, places, locationContinents, now, request.url).catch(() => null),
  ]);
  if (!raw) return json({ error: "no data" }, 502);

  const snapshot = liveSnapshot(raw, {
    coloIdToIATA: places.coloIdToIATA,
    coloByIATA: places.coloByIATA,
    locationByName: places.locationByName,
    locationContinents,
  }, now);
  // Without a baseline every reroute counts as unusual, as before.
  for (const [plan, data] of Object.entries(snapshot.plans)) {
    for (const [loc, l] of Object.entries(data.locations)) {
      const off = usual?.[plan]?.[loc];
      Object.assign(l, { baselineOff: off ?? null, usual: off != null && off >= USUAL_OFF_SHARE });
    }
  }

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
