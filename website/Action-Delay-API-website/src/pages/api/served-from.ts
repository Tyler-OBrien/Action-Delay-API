// GET /api/served-from?location=BKK -> where Cloudflare served that probe location
// over the last 24 h, per plan: city shares, per-hour shares, latency and distance.
//
// The location is checked against /v2/locations before it reaches the GraphQL
// query, which is otherwise fixed. Answers are edge-cached for 5 minutes.

import type { APIRoute } from "astro";
import { graphqlEndpoint, json } from "../../lib/compare/runtime";
import {
  SERVED_FROM_JOBS, citySharesOf, distanceKm, hourlyShares, queryServedFrom, type Plan,
} from "../../lib/servedFrom";
import type { ColoInfo } from "../../../models/cloudflare/colo";
import type { LocationInfo } from "../../../models/cloudflare/locationinfo";

export const prerender = false;

const API_BASE = "https://delay.cloudflare.chaika.me";
const CACHE_SECONDS = 300;

async function restList<T>(path: string): Promise<T[]> {
  const resp = await fetch(`${API_BASE}${path}`);
  if (!resp.ok) throw new Error(`${path} returned HTTP ${resp.status}`);
  const body = await resp.json();
  // A subrequest to /v2/colos reaches the .NET origin ({ data }) rather than the
  // public colo Worker ({ results }); accept either.
  return (body.data ?? body.results ?? []) as T[];
}

function edgeCache(): Cache | null {
  try {
    return (globalThis as any).caches?.default ?? null;
  } catch {
    return null;
  }
}

export const GET: APIRoute = async ({ request, url }) => {
  const location = url.searchParams.get("location")?.trim().toUpperCase() ?? "";
  if (!/^[A-Z0-9-]{2,12}$/.test(location)) return json({ error: "bad location" }, 400);

  const cache = edgeCache();
  const cacheKey = new Request(new URL(`/api/served-from?location=${location}`, request.url).toString());
  const hit = await cache?.match(cacheKey).catch(() => undefined);
  if (hit) return hit;

  let endpoint: string;
  try {
    endpoint = graphqlEndpoint();
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "not configured" }, 503);
  }

  let locations: LocationInfo[];
  let colos: ColoInfo[];
  try {
    [locations, colos] = await Promise.all([restList<LocationInfo>("/v2/locations"), restList<ColoInfo>("/v2/colos")]);
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "lookup failed" }, 502);
  }
  const loc = locations.find((l) => l.locationName.toUpperCase() === location);
  if (!loc) return json({ error: "unknown location" }, 404);

  const coloIdToIATA = new Map(colos.map((c) => [c.ID, c.IATA]));
  const coloByIATA = new Map<string, ColoInfo>();
  for (const c of colos) if (!coloByIATA.has(c.IATA)) coloByIATA.set(c.IATA, c);

  const plans = await Promise.all((Object.keys(SERVED_FROM_JOBS) as Plan[]).map(async (plan) => {
    const points = await queryServedFrom(endpoint, SERVED_FROM_JOBS[plan], { maxPoints: 24, locationName: loc.locationName });
    if (!points?.length) return [plan, null] as const;
    const shares = citySharesOf(points, coloIdToIATA).map((s) => {
      const colo = s.iata === "?" ? undefined : coloByIATA.get(s.iata);
      const km = colo?.lat != null && colo?.long != null && loc.locationLatitude != null
        ? Math.round(distanceKm(loc.locationLatitude, loc.locationLongitude, colo.lat, colo.long))
        : null;
      return { ...s, name: colo?.niceName ?? null, km };
    });
    return [plan, { shares, hourly: hourlyShares(points, coloIdToIATA) }] as const;
  }));

  const body = {
    location: loc.locationName,
    locationName: loc.friendlyLocationName ?? loc.locationName,
    generatedAt: new Date().toISOString(),
    plans: Object.fromEntries(plans),
  };
  const resp = json(body);
  resp.headers.set("cache-control", `public, max-age=60, s-maxage=${CACHE_SECONDS}`);
  // Don't pin an empty answer (e.g. a region whose proxy lacks perfProbes) for five minutes.
  if (cache && plans.some(([, p]) => p)) await cache.put(cacheKey, resp.clone()).catch(() => undefined);
  return resp;
};
