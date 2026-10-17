// Where Cloudflare actually served each probe location: the share of requests per
// city over the last 24 h, from adp-proxy's GraphQL-only `perfProbes` family
// (location_id is the serving colo for the Cloudflare perf jobs).
//
// The query is fixed. The only caller-influenced value is a location name, which
// the API route validates against /v2/locations before it gets here.

/** The jobs behind the /locations Enterprise and Free PoP columns. */
export const SERVED_FROM_JOBS = {
  enterprise: 'cloudflare-worker-uncached-10kb',
  free: 'cloudflare-worker-uncached-10kb-free-plan',
} as const;
export type Plan = keyof typeof SERVED_FROM_JOBS;

/** Every plan the routing pages compare, cheapest first. All are the same Worker. */
export const ROUTING_PLANS = [
  { key: 'free', label: 'Free', job: 'cloudflare-worker-uncached-10kb-free-plan' },
  { key: 'pro', label: 'Pro', job: 'cloudflare-worker-uncached-10kb-pro-plan' },
  { key: 'business', label: 'Business', job: 'cloudflare-worker-uncached-10kb-business-plan' },
  { key: 'enterprise', label: 'Enterprise', job: 'cloudflare-worker-uncached-10kb' },
  { key: 'argo', label: 'Argo', job: 'cloudflare-worker-uncached-10kb-argo' },
  { key: 'spectrum', label: 'Spectrum', job: 'cloudflare-worker-uncached-10kb-spectrum' },
] as const;
export type RoutingPlanKey = (typeof ROUTING_PLANS)[number]['key'];

/** perfProbes reads raw rows, so windows are capped; snapped so cache keys repeat. */
export const MAX_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;
const SNAP_MS = 10 * 60 * 1000;
export function clampWindow(from: number | null, to: number | null, now = Date.now()): { from: number; to: number; clamped: boolean } {
  let end = Number.isFinite(to as number) && to! > 0 ? Math.min(to!, now) : now;
  let start = Number.isFinite(from as number) && from! > 0 ? from! : end - 24 * 60 * 60 * 1000;
  end = Math.ceil(end / SNAP_MS) * SNAP_MS;
  start = Math.floor(start / SNAP_MS) * SNAP_MS;
  const clamped = end - start > MAX_WINDOW_MS;
  if (clamped) start = end - MAX_WINDOW_MS;
  if (start >= end) start = end - SNAP_MS;
  return { from: start, to: end, clamped };
}

/** Top city first; past the palette, cities get greys rather than reusing a colour. */
export const CITY_PALETTE = ['var(--accent-regular)', '#f59e0b', '#14b8a6', '#ec4899', '#0ea5e9', '#84cc16'];
const CITY_OVERFLOW = ['#64748b', '#94a3b8', '#475569', '#cbd5e1'];
export const UNKNOWN_CITY_COLOUR = 'rgba(148,163,184,0.35)';
/** One colour per city, consistent across every list passed in (e.g. two plans in one row). */
export function cityColours(...lists: (CityShare[] | undefined | null)[]): (iata: string) => string {
  const order: string[] = [];
  for (const list of lists) for (const s of list ?? []) if (s.iata !== '?' && !order.includes(s.iata)) order.push(s.iata);
  return (iata) => {
    if (iata === '?') return UNKNOWN_CITY_COLOUR;
    const i = order.indexOf(iata);
    if (i < 0) return CITY_OVERFLOW[0];
    return i < CITY_PALETTE.length ? CITY_PALETTE[i] : CITY_OVERFLOW[(i - CITY_PALETTE.length) % CITY_OVERFLOW.length];
  };
}

export interface ProbePoint {
  time: string;
  locationName: string;
  locationId: string | number | null;
  count: number;
  medianResponseLatency: number | null;
}

export interface CityShare {
  /** IATA code, or '?' when the colo id is missing or unknown. */
  iata: string;
  share: number;
  count: number;
  /** Count-weighted median of the per-colo medians: an approximation, close enough to compare cities. */
  medianMs: number | null;
}

/** A location's top city must carry less than this share to count as split. */
export const SPLIT_THRESHOLD = 0.95;

const HOUR = 60 * 60 * 1000;

export async function queryServedFrom(
  endpoint: string,
  job: string,
  opts: { hours?: number; from?: number; to?: number; maxPoints: number; locationName?: string },
  now = Date.now(),
): Promise<ProbePoint[] | null> {
  const from = new Date(opts.from ?? now - (opts.hours ?? 24) * HOUR).toISOString();
  const to = new Date(opts.to ?? now).toISOString();
  const location = opts.locationName ? `, locationName:[${JSON.stringify(opts.locationName)}]` : '';
  const query = `{ perfProbes(from:${JSON.stringify(from)}, to:${JSON.stringify(to)}, maxPoints:${opts.maxPoints}, jobName:[${JSON.stringify(job)}]${location}) { points { time locationName locationId count medianResponseLatency } } }`;
  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query }),
      signal: AbortSignal.timeout(4000),
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    // A region still on the old proxy has no perfProbes field and answers with errors.
    if (json?.errors?.length) return null;
    return json?.data?.perfProbes?.points ?? null;
  } catch {
    return null;
  }
}

/** -1 ("no colo") is stored unsigned and comes back as 4294967295, sometimes in exponent form. */
export function coloIdOf(value: ProbePoint['locationId']): number {
  if (value == null || value === '') return -1;
  const n = Math.trunc(Number(value));
  return Number.isFinite(n) && n >= 0 && n < 2 ** 31 ? n : -1;
}

function weightedMedian(items: { value: number; weight: number }[]): number | null {
  const v = items.filter((i) => Number.isFinite(i.value) && i.weight > 0).sort((a, b) => a.value - b.value);
  const total = v.reduce((s, i) => s + i.weight, 0);
  if (!total) return null;
  let acc = 0;
  for (const i of v) {
    acc += i.weight;
    if (acc >= total / 2) return i.value;
  }
  return v[v.length - 1].value;
}

/** City shares for one set of points (one location, any number of time buckets). */
export function citySharesOf(points: ProbePoint[], coloIdToIATA: Map<number, string>): CityShare[] {
  const byCity = new Map<string, { count: number; lat: { value: number; weight: number }[] }>();
  for (const p of points) {
    if (!p.count) continue;
    const iata = coloIdToIATA.get(coloIdOf(p.locationId)) ?? '?';
    const entry = byCity.get(iata) ?? { count: 0, lat: [] };
    entry.count += p.count;
    if (p.medianResponseLatency != null) entry.lat.push({ value: p.medianResponseLatency, weight: p.count });
    byCity.set(iata, entry);
  }
  const total = [...byCity.values()].reduce((s, e) => s + e.count, 0);
  if (!total) return [];
  return [...byCity.entries()]
    .map(([iata, e]) => ({ iata, share: e.count / total, count: e.count, medianMs: weightedMedian(e.lat) }))
    .sort((a, b) => (a.iata === '?' ? 1 : b.iata === '?' ? -1 : b.share - a.share));
}

/** Shares per location, for the table's per-cell bars. */
export function sharesByLocation(points: ProbePoint[], coloIdToIATA: Map<number, string>): Map<string, CityShare[]> {
  const byLocation = new Map<string, ProbePoint[]>();
  for (const p of points) {
    const list = byLocation.get(p.locationName) ?? [];
    list.push(p);
    byLocation.set(p.locationName, list);
  }
  return new Map([...byLocation].map(([loc, pts]) => [loc, citySharesOf(pts, coloIdToIATA)]));
}

/** Per-hour shares, oldest first, for the 24-cell strip. */
export function hourlyShares(points: ProbePoint[], coloIdToIATA: Map<number, string>, hours = 24): { time: number; shares: CityShare[] }[] {
  const byTime = new Map<number, ProbePoint[]>();
  for (const p of points) {
    const t = Date.parse(p.time);
    if (Number.isNaN(t)) continue;
    const list = byTime.get(t) ?? [];
    list.push(p);
    byTime.set(t, list);
  }
  return [...byTime.entries()]
    .sort(([a], [b]) => a - b)
    .slice(-hours)
    .map(([time, pts]) => ({ time, shares: citySharesOf(pts, coloIdToIATA) }));
}

export function isSplit(shares: CityShare[] | undefined): boolean {
  const top = shares?.find((s) => s.iata !== '?');
  return !!top && top.share < SPLIT_THRESHOLD;
}

/** The biggest city that isn't the top one, for the table's runner-up label. */
export function runnerUp(shares: CityShare[] | undefined): CityShare | null {
  return shares?.filter((s) => s.iata !== '?')[1] ?? null;
}

export function pct(share: number): string {
  return share >= 0.995 ? '100%' : share < 0.01 ? '<1%' : `${Math.round(share * 100)}%`;
}

export function shareLabel(shares: CityShare[]): string {
  return shares
    .filter((s) => s.share >= 0.01)
    .map((s) => `${s.iata === '?' ? 'unknown' : s.iata} ${pct(s.share)}`)
    .join(' · ');
}

/** Great-circle distance in km. */
export function distanceKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(a)));
}

/**
 * One plain sentence for a plan, e.g. "Enterprise was served from BKK 56% of the
 * time; the rest mostly went to SIN (+25 ms)."
 */
export function summarise(
  planLabel: string,
  shares: CityShare[],
  cityName: (iata: string) => string = (i) => i,
  /** The probe's own city; when it never served the probe, saying so is the headline. */
  home?: string,
): string | null {
  const known = shares.filter((s) => s.iata !== '?');
  if (!known.length) return null;
  const [top, second] = known;
  if (top.share >= SPLIT_THRESHOLD) return `${planLabel} was served from ${cityName(top.iata)} the whole time.`;
  let sentence = `${planLabel} was served from ${cityName(top.iata)} ${pct(top.share)} of the time`;
  if (second) {
    const delta = top.medianMs != null && second.medianMs != null ? Math.round(second.medianMs - top.medianMs) : null;
    // Only a slower second city is worth a number; a faster one would read as noise.
    const cost = delta != null && delta >= 1 ? ` (+${delta} ms)` : '';
    sentence += `; the rest mostly went to ${cityName(second.iata)}${cost}`;
  }
  sentence += '.';
  if (home && !known.some((s) => s.iata === home)) sentence += ` It was never served from ${cityName(home)}.`;
  return sentence;
}

/** Cloudflare's load-balancing regions, folded into the continents locations use. */
export const CONTINENT_BY_LB_REGION: Record<string, string> = {
  WNAM: 'NA', ENAM: 'NA',
  WEU: 'EU', EEU: 'EU',
  SSAM: 'SA', NSAM: 'SA',
  SEAS: 'AS', NEAS: 'AS', SAS: 'AS',
  OC: 'OC', ME: 'ME',
  SAF: 'AF', NAF: 'AF',
};
export function continentOf(cfRegionLB: string | null | undefined): string | null {
  return cfRegionLB ? CONTINENT_BY_LB_REGION[cfRegionLB.toUpperCase()] ?? null : null;
}

/** A city share with its distance from the probe and its continent, as the routing APIs return it. */
export interface PlacedShare extends CityShare {
  km: number | null;
  continent?: string | null;
}

/**
 * perfProbes for several plans in one GraphQL request, one aliased root per plan
 * (adp-proxy allows up to 10 roots). Any error, including a proxy without
 * perfProbes, returns null for every plan.
 */
export async function queryPlansServedFrom(
  endpoint: string,
  plans: readonly { key: string; job: string }[],
  opts: { from: number; to: number; maxPoints: number; locationName?: string },
): Promise<Record<string, ProbePoint[]> | null> {
  const from = JSON.stringify(new Date(opts.from).toISOString());
  const to = JSON.stringify(new Date(opts.to).toISOString());
  const location = opts.locationName ? `, locationName:[${JSON.stringify(opts.locationName)}]` : '';
  const roots = plans.map((p, i) =>
    `p${i}: perfProbes(from:${from}, to:${to}, maxPoints:${opts.maxPoints}, jobName:[${JSON.stringify(p.job)}]${location}) { points { time locationName locationId count medianResponseLatency } }`);
  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ query: `{ ${roots.join(' ')} }` }),
      signal: AbortSignal.timeout(8000),
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    if (json?.errors?.length) return null;
    return Object.fromEntries(plans.map((p, i) => [p.key, json?.data?.[`p${i}`]?.points ?? []]));
  } catch {
    return null;
  }
}

export interface ColoPlace { IATA: string; niceName?: string; lat?: number; long?: number; cfRegionLB?: string }
export interface LocationPlace { locationName: string; locationLatitude: number; locationLongitude: number }

/** Adds each city's distance from the probe (km, rounded), name and continent to its shares. */
export function placeShares(shares: CityShare[], loc: LocationPlace | undefined, coloByIATA: Map<string, ColoPlace>): (PlacedShare & { name: string | null })[] {
  return shares.map((s) => {
    const colo = s.iata === '?' ? undefined : coloByIATA.get(s.iata);
    const km = colo?.lat != null && colo?.long != null && loc?.locationLatitude != null
      ? Math.round(distanceKm(loc.locationLatitude, loc.locationLongitude, colo.lat, colo.long))
      : null;
    return { ...s, km, name: colo?.niceName ?? null, continent: continentOf(colo?.cfRegionLB) };
  });
}

type PlanShares = Record<string, PlacedShare[]> | null | undefined;

/** A location's nearest PoP: the closest city any plan served it from in the window. */
function nearestCity(allPlans: Record<string, PlanShares>, location: string): PlacedShare | null {
  let best: PlacedShare | null = null;
  for (const plan of Object.values(allPlans)) {
    for (const s of plan?.[location] ?? []) {
      if (s.iata !== '?' && s.km != null && (!best || s.km < best.km!)) best = s;
    }
  }
  return best;
}

/** Latency at the nearest PoP: this plan's own, else the fastest plan that used it. */
function nearestBaseline(allPlans: Record<string, PlanShares>, planKey: string, location: string, nearest: PlacedShare): number | null {
  const own = allPlans[planKey]?.[location]?.find((s) => s.iata === nearest.iata)?.medianMs;
  if (own != null) return own;
  const others = Object.values(allPlans)
    .map((p) => p?.[location]?.find((s) => s.iata === nearest.iata)?.medianMs)
    .filter((v): v is number => v != null);
  return others.length ? Math.min(...others) : null;
}

/** A share of a location's traffic this big or more counts as the location being sent elsewhere. */
export const NOTABLE_SHARE = 0.05;

export interface PlanContinentStats {
  plan: string;
  /** Share of probes served on the location's own continent. */
  inContinentShare: number;
  /** Share served from another continent. */
  crossShare: number;
  /** Median latency added to traffic not served at the location's nearest PoP, in ms. */
  medianExtraMs: number | null;
  /** Locations that sent at least NOTABLE_SHARE of their traffic to another continent. */
  abroadCount: number;
  locationCount: number;
}

/**
 * Per plan: how much traffic left its continent, and what any reroute away from a
 * location's nearest PoP cost in latency.
 */
export function continentStats(
  allPlans: Record<string, PlanShares>,
  locationContinents: Record<string, string | null | undefined>,
): PlanContinentStats[] {
  return Object.keys(allPlans).map((plan) => {
    let total = 0, cross = 0, abroad = 0, locations = 0;
    const extras: { value: number; weight: number }[] = [];
    for (const [location, shares] of Object.entries(allPlans[plan] ?? {})) {
      const home = locationContinents[location];
      const known = shares.filter((s) => s.iata !== '?' && s.continent);
      if (!home || !known.length) continue;
      locations++;
      const locTotal = known.reduce((a, s) => a + s.count, 0);
      const locCross = known.filter((s) => s.continent !== home).reduce((a, s) => a + s.count, 0);
      total += locTotal;
      cross += locCross;
      if (locTotal && locCross / locTotal >= NOTABLE_SHARE) abroad++;
      const nearest = nearestCity(allPlans, location);
      const baseline = nearest && nearestBaseline(allPlans, plan, location, nearest);
      if (!nearest || baseline == null) continue;
      for (const s of known) {
        if (s.iata !== nearest.iata && s.medianMs != null) extras.push({ value: s.medianMs - baseline, weight: s.count });
      }
    }
    return {
      plan,
      inContinentShare: total ? 1 - cross / total : 0,
      crossShare: total ? cross / total : 0,
      medianExtraMs: weightedMedian(extras),
      abroadCount: abroad,
      locationCount: locations,
    };
  });
}

/** A city at least this much slower than the nearest PoP makes a move worth listing. */
export const SLOW_MOVE_MS = 20;

export interface RerouteRow {
  location: string;
  nearest: PlacedShare;
  /** This plan's share at the nearest city (0 when it never used it). */
  atNearest: number;
  /** The biggest city this plan used that was slow or on another continent. */
  movedTo: PlacedShare | null;
  /** movedTo's median latency minus the nearest PoP's. */
  extraMs: number | null;
  /** movedTo is on a different continent from the probe location. */
  crossContinent: boolean;
  /** Traffic-weighted extra ms across all of this plan's moves, for ordering. */
  weightedExtraMs: number;
}

/**
 * For one plan, locations that sent at least NOTABLE_SHARE of their traffic somewhere
 * that cost SLOW_MOVE_MS or more over their nearest PoP, or to another continent.
 * Worst (most latency added overall) first.
 */
export function rerouteRows(
  planKey: string,
  allPlans: Record<string, PlanShares>,
  locations: string[],
  locationContinents: Record<string, string | null | undefined> = {},
): RerouteRow[] {
  const rows: RerouteRow[] = [];
  for (const location of locations) {
    const nearest = nearestCity(allPlans, location);
    const own = allPlans[planKey]?.[location]?.filter((s) => s.iata !== '?');
    if (!nearest || !own?.length) continue;
    const baseline = nearestBaseline(allPlans, planKey, location, nearest);
    const home = locationContinents[location];
    const total = own.reduce((a, s) => a + s.share, 0) || 1;
    const extraOf = (s: PlacedShare) => (s.medianMs != null && baseline != null ? s.medianMs - baseline : null);
    const isCross = (s: PlacedShare) => !!home && !!s.continent && s.continent !== home;
    const moves = own.filter((s) => s.iata !== nearest.iata && (isCross(s) || (extraOf(s) ?? 0) >= SLOW_MOVE_MS));
    const movedShare = moves.reduce((a, s) => a + s.share, 0) / total;
    if (movedShare < NOTABLE_SHARE) continue;
    const movedTo = [...moves].sort((a, b) => b.share - a.share)[0];
    rows.push({
      location,
      nearest,
      atNearest: (own.find((s) => s.iata === nearest.iata)?.share ?? 0) / total,
      movedTo,
      extraMs: extraOf(movedTo) != null ? Math.round(extraOf(movedTo)!) : null,
      crossContinent: isCross(movedTo),
      weightedExtraMs: moves.reduce((a, s) => a + Math.max(0, extraOf(s) ?? 0) * (s.share / total), 0),
    });
  }
  return rows.sort((a, b) => b.weightedExtraMs - a.weightedExtraMs);
}
