// Where Cloudflare actually served each probe location: the share of requests per
// city over the last 24 h, from adp-proxy's GraphQL-only `perfProbes` family
// (location_id is the serving colo for the Cloudflare perf jobs).
//
// The query is fixed. The only caller-influenced value is a location name, which
// the API route validates against /v2/locations before it gets here.

/**
 * The jobs behind the /locations Enterprise and Free PoP columns. "Enterprise" there is
 * the Spectrum job: Enterprise's best routing tier, the best case a site can get.
 */
export const SERVED_FROM_JOBS = {
  enterprise: 'cloudflare-worker-uncached-10kb-spectrum',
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

/** The best routing level: the served-from popups show it beside the selected plan. */
export const BASELINE_PLAN = 'spectrum';
export function panelPlansFor(planKey: string): string[] {
  return planKey === BASELINE_PLAN ? [BASELINE_PLAN] : [planKey, BASELINE_PLAN];
}
export const BASELINE_LABELS = { [BASELINE_PLAN]: 'Spectrum (best case)' };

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

function weightedQuantile(items: { value: number; weight: number }[], q: number): number | null {
  const v = items.filter((i) => Number.isFinite(i.value) && i.weight > 0).sort((a, b) => a.value - b.value);
  const total = v.reduce((s, i) => s + i.weight, 0);
  if (!total) return null;
  let acc = 0;
  for (const i of v) {
    acc += i.weight;
    if (acc >= total * q) return i.value;
  }
  return v[v.length - 1].value;
}

function weightedMedian(items: { value: number; weight: number }[]): number | null {
  return weightedQuantile(items, 0.5);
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
  opts: { from: number; to: number; maxPoints: number; locationName?: string; timeoutMs?: number },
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
      signal: AbortSignal.timeout(opts.timeoutMs ?? 8000),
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
  /** Average latency added per request by not being served at the location's nearest PoP, in ms. */
  avgAddedMs: number | null;
  /** The added latency the slowest 5% of requests reach, judged by the city they were served from, in ms. */
  p95AddedMs: number | null;
  /** Share of requests served somewhere at least SLOW_MOVE_MS slower than the nearest PoP. */
  slowShare: number | null;
}

/**
 * Per plan: how much traffic left its continent, and the latency that serving
 * requests away from their location's nearest PoP added, averaged over all requests.
 */
export function continentStats(
  allPlans: Record<string, PlanShares>,
  locationContinents: Record<string, string | null | undefined>,
): PlanContinentStats[] {
  return Object.keys(allPlans).map((plan) => {
    let total = 0, cross = 0;
    // Faster-than-nearest moves count as no cost, so this never goes negative.
    let addedMs = 0, addedCount = 0;
    const added: { value: number; weight: number }[] = [];
    for (const [location, shares] of Object.entries(allPlans[plan] ?? {})) {
      const home = locationContinents[location];
      const known = shares.filter((s) => s.iata !== '?' && s.continent);
      if (!home || !known.length) continue;
      const locTotal = known.reduce((a, s) => a + s.count, 0);
      const locCross = known.filter((s) => s.continent !== home).reduce((a, s) => a + s.count, 0);
      total += locTotal;
      cross += locCross;
      const nearest = nearestCity(allPlans, location);
      const baseline = nearest && nearestBaseline(allPlans, plan, location, nearest);
      if (!nearest || baseline == null) continue;
      for (const s of known) {
        if (s.medianMs == null) continue;
        const extra = s.iata === nearest.iata ? 0 : Math.max(0, s.medianMs - baseline);
        addedCount += s.count;
        addedMs += extra * s.count;
        added.push({ value: extra, weight: s.count });
      }
    }
    return {
      plan,
      inContinentShare: total ? 1 - cross / total : 0,
      crossShare: total ? cross / total : 0,
      avgAddedMs: addedCount ? addedMs / addedCount : null,
      p95AddedMs: weightedQuantile(added, 0.95),
      slowShare: addedCount ? added.filter((a) => a.value >= SLOW_MOVE_MS).reduce((n, a) => n + a.weight, 0) / addedCount : null,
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

export interface CrossHours {
  /** Every location pooled. */
  all: (number | null)[];
  /** Keyed by the probe location's continent. */
  byContinent: Record<string, (number | null)[]>;
}

/**
 * Share of requests served from another continent than the probe's, per UTC hour of
 * day (index 0 = 00:00 UTC), pooled over every day in the points: for all locations
 * and per location continent. Hours with no classifiable requests are null.
 */
export function crossByHour(
  points: ProbePoint[],
  coloContinent: Map<number, string | null>,
  locationContinents: Record<string, string | null | undefined>,
): CrossHours {
  const empty = () => ({ total: new Array(24).fill(0), cross: new Array(24).fill(0) });
  const all = empty();
  const groups = new Map<string, ReturnType<typeof empty>>();
  for (const p of points) {
    const home = locationContinents[p.locationName];
    const served = coloContinent.get(coloIdOf(p.locationId));
    if (!p.count || !home || !served) continue;
    const hour = new Date(p.time).getUTCHours();
    if (!Number.isFinite(hour)) continue;
    if (!groups.has(home)) groups.set(home, empty());
    for (const g of [all, groups.get(home)!]) {
      g.total[hour] += p.count;
      if (served !== home) g.cross[hour] += p.count;
    }
  }
  const shares = (g: ReturnType<typeof empty>) => g.total.map((t, h) => (t ? g.cross[h] / t : null));
  return { all: shares(all), byContinent: Object.fromEntries([...groups].map(([k, g]) => [k, shares(g)])) };
}

/** A city needs this share on some plan before its latency can set a location's best. */
const BEST_MIN_SHARE = 0.01;

/** The fastest city median any plan reached for a location, ignoring cities with a sliver of traffic. */
export function bestLatency(allPlans: Record<string, PlanShares>, location: string): number | null {
  let best: number | null = null;
  for (const plan of Object.values(allPlans)) {
    for (const s of plan?.[location] ?? []) {
      if (s.iata !== '?' && s.medianMs != null && s.share >= BEST_MIN_SHARE && (best == null || s.medianMs < best)) best = s.medianMs;
    }
  }
  return best;
}

export type CellKind = 'fast' | 'slowSameContinent' | 'otherContinent' | 'unknown';

/**
 * Where a city falls for a location: another continent; else within SLOW_MOVE_MS of the
 * location's best latency ("fast"); else slower on the same continent.
 */
export function cellKind(s: PlacedShare, bestMs: number | null, home: string | null | undefined): CellKind {
  if (s.iata === '?' || !s.continent || !home) return 'unknown';
  if (s.continent !== home) return 'otherContinent';
  if (bestMs == null || s.medianMs == null) return 'unknown';
  return s.medianMs - bestMs < SLOW_MOVE_MS ? 'fast' : 'slowSameContinent';
}

/** How one plan split a location's traffic between the cellKind buckets (shares sum to 1). */
export function cellSegments(shares: PlacedShare[], bestMs: number | null, home: string | null | undefined): Record<CellKind, number> {
  const out: Record<CellKind, number> = { fast: 0, slowSameContinent: 0, otherContinent: 0, unknown: 0 };
  const total = shares.reduce((a, s) => a + s.count, 0);
  if (!total) return out;
  for (const s of shares) out[cellKind(s, bestMs, home)] += s.count / total;
  return out;
}

/** Live mode: minutes in the strip, minutes counted as "right now", and the share that makes a location rerouted. */
export const LIVE_MINUTES = 15;
export const LIVE_RECENT_MINUTES = 5;
export const LIVE_REROUTED_SHARE = 0.2;
/** A minute counts as complete once it holds this share of a typical minute's requests. */
const LIVE_COMPLETE_MINUTE = 0.8;
const MINUTE = 60 * 1000;

export interface LiveMinute { off: number; cross: number }
export interface LiveLocation {
  /** Last LIVE_RECENT_MINUTES, largest first; medianMs is the city's median over the whole window. */
  recent: PlacedShare[];
  /** One cell per minute in `minutes`: share not fast / on another continent, null with no data. */
  strip: (LiveMinute | null)[];
  off: number;
  cross: number;
  rerouted: boolean;
  /** The biggest recent city that wasn't fast, with its extra ms over the location's best. */
  movedTo: (PlacedShare & { extraMs: number | null }) | null;
  /** First minute of the current rerouted streak; sinceStart when it began before the window. */
  since: string | null;
  sinceStart: boolean;
}
export interface LivePlan {
  minute: (LiveMinute | null)[];
  recent: LiveMinute & { rerouted: number; locations: number };
  locations: Record<string, LiveLocation>;
}
export interface LiveSnapshot {
  newest: string | null;
  minutes: string[];
  plans: Record<string, LivePlan>;
  /** Last LIVE_RECENT_MINUTES per plan and location, in the RoutingMatrix shape. */
  shares: Record<string, Record<string, PlacedShare[]>>;
}

/**
 * The last LIVE_MINUTES one-minute buckets for every plan. Minutes still filling (at or
 * after `now`'s minute, or with too few requests yet) are dropped. Each city is judged once, from its
 * median over the whole window (5 probes a minute is too few to judge a minute alone).
 */
export function liveSnapshot(
  raw: Record<string, ProbePoint[]>,
  ctx: {
    coloIdToIATA: Map<number, string>;
    coloByIATA: Map<string, ColoPlace>;
    locationByName: Map<string, LocationPlace>;
    locationContinents: Record<string, string | null | undefined>;
  },
  now = Date.now(),
): LiveSnapshot {
  const filling = Math.floor(now / MINUTE) * MINUTE;
  const timeOf = (p: ProbePoint) => Math.floor(Date.parse(p.time) / MINUTE) * MINUTE;
  // Probes land over a minute or two, so the latest buckets are often partial. The newest
  // minute shown is the latest one holding most of a typical minute's requests.
  const perMinute = new Map<number, number>();
  for (const pts of Object.values(raw)) for (const p of pts) {
    const t = timeOf(p);
    if (t < filling) perMinute.set(t, (perMinute.get(t) ?? 0) + (p.count || 0));
  }
  const totals = [...perMinute.values()].sort((a, b) => a - b);
  const typical = totals.length ? totals[Math.floor(totals.length / 2)] : 0;
  let newest = -Infinity;
  for (const [t, n] of perMinute) if (n >= LIVE_COMPLETE_MINUTE * typical && t > newest) newest = t;
  if (!Number.isFinite(newest)) return { newest: null, minutes: [], plans: {}, shares: {} };
  const minuteTimes = Array.from({ length: LIVE_MINUTES }, (_, i) => newest - (LIVE_MINUTES - 1 - i) * MINUTE);
  const first = minuteTimes[0];
  const recentFrom = newest - (LIVE_RECENT_MINUTES - 1) * MINUTE;
  const place = (pts: ProbePoint[], loc: string) =>
    placeShares(citySharesOf(pts, ctx.coloIdToIATA), ctx.locationByName.get(loc.toUpperCase()), ctx.coloByIATA);

  // Points in the window, per plan and location.
  const byPlan: Record<string, Map<string, ProbePoint[]>> = {};
  for (const [plan, pts] of Object.entries(raw)) {
    const m = new Map<string, ProbePoint[]>();
    for (const p of pts) {
      const t = timeOf(p);
      if (t < first || t > newest || !p.count) continue;
      if (!m.has(p.locationName)) m.set(p.locationName, []);
      m.get(p.locationName)!.push(p);
    }
    byPlan[plan] = m;
  }
  const window: Record<string, Record<string, PlacedShare[]>> = {};
  for (const [plan, m] of Object.entries(byPlan)) window[plan] = Object.fromEntries([...m].map(([loc, pts]) => [loc, place(pts, loc)]));

  const plans: Record<string, LivePlan> = {};
  const shares: Record<string, Record<string, PlacedShare[]>> = {};
  for (const [plan, m] of Object.entries(byPlan)) {
    const minuteTotals = minuteTimes.map(() => ({ known: 0, off: 0, cross: 0 }));
    const recentTotals = { known: 0, off: 0, cross: 0 };
    const locations: Record<string, LiveLocation> = {};
    shares[plan] = {};
    for (const [loc, pts] of m) {
      const home = ctx.locationContinents[loc];
      const bestMs = bestLatency(window, loc);
      const cities = new Map(window[plan][loc].map((s) => [s.iata, s]));
      const kindOf = (iata: string): CellKind => {
        const s = cities.get(iata);
        return s ? cellKind(s, bestMs, home) : 'unknown';
      };
      const cells = minuteTimes.map(() => ({ known: 0, off: 0, cross: 0 }));
      const recentCell = { known: 0, off: 0, cross: 0 };
      for (const p of pts) {
        const kind = kindOf(ctx.coloIdToIATA.get(coloIdOf(p.locationId)) ?? '?');
        if (kind === 'unknown') continue;
        const off = kind !== 'fast' ? p.count : 0, cross = kind === 'otherContinent' ? p.count : 0;
        const i = (timeOf(p) - first) / MINUTE;
        for (const c of [cells[i], minuteTotals[i], ...(timeOf(p) >= recentFrom ? [recentCell, recentTotals] : [])]) {
          c.known += p.count; c.off += off; c.cross += cross;
        }
      }
      const recentPts = pts.filter((p) => timeOf(p) >= recentFrom);
      if (!recentPts.length) continue;
      // Recent shares, judged by the whole window's medians so they agree with the strip.
      const recent = place(recentPts, loc).map((s) => ({ ...s, medianMs: cities.get(s.iata)?.medianMs ?? s.medianMs }));
      shares[plan][loc] = recent;
      if (!recentCell.known) continue;
      const strip = cells.map((c) => (c.known ? { off: c.off / c.known, cross: c.cross / c.known } : null));
      const off = recentCell.off / recentCell.known;
      const rerouted = off >= LIVE_REROUTED_SHARE;
      let start = strip.length;
      while (start > 0 && (strip[start - 1]?.off ?? 0) >= LIVE_REROUTED_SHARE) start--;
      const moved = recent.find((s) => s.iata !== '?' && cellKind(s, bestMs, home) !== 'fast');
      locations[loc] = {
        recent,
        strip,
        off,
        cross: recentCell.cross / recentCell.known,
        rerouted,
        movedTo: moved ? { ...moved, extraMs: moved.medianMs != null && bestMs != null ? Math.round(moved.medianMs - bestMs) : null } : null,
        since: rerouted && start < strip.length ? new Date(minuteTimes[start]).toISOString() : null,
        sinceStart: rerouted && start === 0,
      };
    }
    const values = Object.values(locations);
    plans[plan] = {
      minute: minuteTotals.map((c) => (c.known ? { off: c.off / c.known, cross: c.cross / c.known } : null)),
      recent: {
        off: recentTotals.known ? recentTotals.off / recentTotals.known : 0,
        cross: recentTotals.known ? recentTotals.cross / recentTotals.known : 0,
        rerouted: values.filter((l) => l.rerouted).length,
        locations: values.length,
      },
      locations,
    };
  }
  return { newest: new Date(newest).toISOString(), minutes: minuteTimes.map((t) => new Date(t).toISOString()), plans, shares };
}

/** A location counts as "usually rerouted" on a plan when its baseline off share is at least this. */
export const USUAL_OFF_SHARE = 0.5;

/**
 * Per plan and location, the share of probes that were "off": served on another continent or
 * SLOW_MOVE_MS+ slower than the location's best city (the same rule Live and the matrix use).
 * Fed a baseline window, it tells routine reroutes (CGK -> LAX all day) from new ones.
 */
export function usualOffShares(
  byPlan: Record<string, Record<string, PlacedShare[]>>,
  locationContinents: Record<string, string | null | undefined>,
): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  const locations = new Set(Object.values(byPlan).flatMap((p) => Object.keys(p ?? {})));
  const best = new Map([...locations].map((loc) => [loc, bestLatency(byPlan, loc)]));
  for (const [plan, byLoc] of Object.entries(byPlan)) {
    out[plan] = {};
    for (const [loc, shares] of Object.entries(byLoc ?? {})) {
      const seg = cellSegments(shares, best.get(loc) ?? null, locationContinents[loc]);
      const known = 1 - seg.unknown;
      if (known > 0) out[plan][loc] = (seg.slowSameContinent + seg.otherContinent) / known;
    }
  }
  return out;
}

export interface RerouteEntry {
  location: string;
  continent: string | null | undefined;
  /** Share of recent probes rerouted (off) and on another continent. */
  off: number;
  cross: number;
  extraMs: number | null;
  /** First minute of the current streak (ISO); null when it covers the whole window. */
  since: string | null;
  sinceStart: boolean;
  usual: boolean;
}

/** North America and Europe get their own sections (most probes, most readers); the rest share one. */
export const REROUTE_SECTIONS = [
  { key: 'NA', label: 'North America' },
  { key: 'EU', label: 'Europe' },
  { key: 'other', label: 'Elsewhere' },
] as const;

/**
 * Orders rerouted locations for "right now": unusual ones by region (NA, EU, elsewhere),
 * newest streak first, then ones running the whole window, then ones easing off (each by
 * severity). Locations that are usually rerouted on this plan go in a separate list, worst first.
 */
export function groupReroutes<T extends RerouteEntry>(entries: T[]): {
  sections: { key: string; label: string; rows: T[] }[];
  usual: T[];
} {
  const severity = (a: T, b: T) => b.cross - a.cross || b.off - a.off || (b.extraMs ?? 0) - (a.extraMs ?? 0);
  // 0: a streak that started inside the window (newest first), 1: one running the whole window,
  // 2: rerouted over the last minutes but not in the newest one (easing off).
  const stage = (e: T) => (e.since && !e.sinceStart ? 0 : e.sinceStart ? 1 : 2);
  const order = (a: T, b: T) => {
    if (stage(a) !== stage(b)) return stage(a) - stage(b);
    if (stage(a) === 0 && a.since !== b.since) return a.since! < b.since! ? 1 : -1;
    return severity(a, b);
  };
  const unusual = entries.filter((e) => !e.usual);
  const sectionOf = (e: T) => (e.continent === 'NA' || e.continent === 'EU' ? e.continent : 'other');
  return {
    sections: REROUTE_SECTIONS.map((s) => ({ key: s.key, label: s.label, rows: unusual.filter((e) => sectionOf(e) === s.key).sort(order) })),
    usual: entries.filter((e) => e.usual).sort(severity),
  };
}
