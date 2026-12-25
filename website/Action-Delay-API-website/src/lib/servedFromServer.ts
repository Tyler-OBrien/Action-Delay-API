// Server-side pieces shared by /api/served-from, /api/routing-summary and /api/routing-live.

import { json } from "./compare/runtime";
import { ROUTING_PLANS, abroadShares, queryRoutingCounts, type AbroadShare } from "./servedFrom";
import type { ColoInfo } from "../../models/cloudflare/colo";
import type { LocationInfo } from "../../models/cloudflare/locationinfo";
import { SITE_KEY } from "./provider";

const API_BASE = "https://delay.cloudflare.chaika.me";

async function restList<T>(path: string): Promise<T[]> {
  const resp = await fetch(`${API_BASE}${path}`);
  if (!resp.ok) throw new Error(`${path} returned HTTP ${resp.status}`);
  const body = await resp.json();
  // A subrequest to /v2/colos reaches the .NET origin ({ data }) rather than the
  // public colo Worker ({ results }); accept either.
  return (body.data ?? body.results ?? []) as T[];
}

export interface Places {
  locations: LocationInfo[];
  locationByName: Map<string, LocationInfo>;
  /** The same grouping as the region charts: the location's friendlyRegionName. */
  locationContinents: Record<string, string | null>;
  coloIdToIATA: Map<number, string>;
  coloByIATA: Map<string, ColoInfo>;
}

export async function loadPlaces(): Promise<Places> {
  const [locations, colos] = await Promise.all([restList<LocationInfo>("/v2/locations"), restList<ColoInfo>("/v2/colos")]);
  const coloByIATA = new Map<string, ColoInfo>();
  for (const c of colos) if (!coloByIATA.has(c.IATA)) coloByIATA.set(c.IATA, c);
  return {
    locations,
    locationByName: new Map(locations.map((l) => [l.locationName.toUpperCase(), l])),
    locationContinents: Object.fromEntries(locations.map((l) => [l.locationName, l.friendlyRegionName ?? null])),
    coloIdToIATA: new Map(colos.map((c) => [c.ID, c.IATA])),
    coloByIATA,
  };
}

/**
 * Bunny's scripts have no cache of their own, so that build keeps the last answers in memory: a visit only waits for
 * the database when this copy of the script hasn't answered the same question within its s-maxage.
 */
const KEPT = 200;
const kept = new Map<string, { until: number; body: string; headers: [string, string][] }>();
const memoryCache = {
  async match(key: Request) {
    const hit = kept.get(key.url);
    return hit && hit.until > Date.now() ? new Response(hit.body, { headers: hit.headers }) : undefined;
  },
  async put(key: Request, response: Response) {
    const seconds = Number(/s-maxage=(\d+)/.exec(response.headers.get("cache-control") ?? "")?.[1] ?? 0);
    const body = await response.text();
    kept.delete(key.url);
    kept.set(key.url, { until: Date.now() + seconds * 1000, body, headers: [...response.headers] });
    if (kept.size > KEPT) kept.delete(kept.keys().next().value!);
  },
};

export function edgeCache(): Pick<Cache, "match" | "put"> | null {
  if (SITE_KEY === "bunny") return memoryCache as Pick<Cache, "match" | "put">;
  try {
    return (globalThis as any).caches?.default ?? null;
  } catch {
    return null;
  }
}

/** Parses an ms epoch query parameter; anything else is null. */
export function msParam(value: string | null): number | null {
  if (value == null || !/^\d{10,14}$/.test(value)) return null;
  return Number(value);
}

export type RoutingBaseline = Record<string, Record<string, AbroadShare>>;

/**
 * Per plan and location, the share of requests sent to another continent over `windows`, pooled:
 * the "usual" that /routing judges reroutes against. Edge-cached for `ttlMs`, keyed by the windows.
 * They have to line up with the rollup's buckets (see queryRoutingCounts). `places` is a promise so
 * the lookup and the query run side by side.
 */
export async function routingBaseline(
  endpoint: string, places: Promise<Places>, windows: { from: number; to: number }[], origin: string, ttlMs: number,
): Promise<RoutingBaseline | null> {
  const cache = edgeCache();
  const { from } = windows[0], { to } = windows[windows.length - 1];
  const key = new Request(new URL(`/api/routing-baseline?from=${from}&to=${to}&n=${windows.length}`, origin).toString());
  const hit = await cache?.match(key).catch(() => undefined);
  if (hit) return hit.json();
  const [points, p] = await Promise.all([queryRoutingCounts(endpoint, ROUTING_PLANS, windows), places]);
  if (!points) return null;
  const result = abroadShares(points, ROUTING_PLANS, p.coloIdToIATA, p.coloByIATA, p.locationContinents);
  if (cache) {
    const resp = json(result);
    resp.headers.set("cache-control", `public, s-maxage=${Math.round(ttlMs / 1000)}`);
    await cache.put(key, resp).catch(() => undefined);
  }
  return result;
}
