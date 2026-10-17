// Server-side pieces shared by /api/served-from and /api/routing-summary.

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
