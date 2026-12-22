// Server-side pieces shared by /api/served-from, /api/routing-summary and /api/routing-live.

import { json } from "./compare/runtime";
import { ROUTING_PLANS, placeShares, queryPlansServedFrom, sharesByLocation, usualShares, type UsualShare } from "./servedFrom";
import type { ColoInfo } from "../../models/cloudflare/colo";
import type { LocationInfo } from "../../models/cloudflare/locationinfo";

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
    coloIdToIATA: new Map(colos.map((c) => [c.ID, c.IATA])),
    coloByIATA,
  };
}

export function edgeCache(): Cache | null {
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

export type RoutingBaseline = Record<string, Record<string, UsualShare>>;

/**
 * Per plan and location, how often probes were rerouted (and sent to another continent) over
 * `windows`, pooled: the "usual" that /routing judges reroutes against. Edge-cached for `ttlMs`,
 * keyed by the windows, so callers should snap them.
 */
export async function routingBaseline(
  endpoint: string, places: Places, locationContinents: Record<string, string | null>,
  windows: { from: number; to: number }[], origin: string, ttlMs: number,
): Promise<RoutingBaseline | null> {
  const cache = edgeCache();
  const { from } = windows[0], { to } = windows[windows.length - 1];
  const key = new Request(new URL(`/api/routing-baseline?from=${from}&to=${to}&n=${windows.length}`, origin).toString());
  const hit = await cache?.match(key).catch(() => undefined);
  if (hit) return hit.json();
  const raw = await queryPlansServedFrom(endpoint, ROUTING_PLANS, { from, to, windows, maxPoints: 1, timeoutMs: 25000 });
  if (!raw) return null;
  const byPlan = Object.fromEntries(ROUTING_PLANS.map((p) => [p.key, Object.fromEntries(
    [...sharesByLocation(raw[p.key] ?? [], places.coloIdToIATA)].map(([loc, shares]) =>
      [loc, placeShares(shares, places.locationByName.get(loc.toUpperCase()), places.coloByIATA)]),
  )]));
  const result = usualShares(byPlan, locationContinents);
  if (cache) {
    const resp = json(result);
    resp.headers.set("cache-control", `public, s-maxage=${Math.round(ttlMs / 1000)}`);
    await cache.put(key, resp).catch(() => undefined);
  }
  return result;
}
