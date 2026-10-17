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

/** A city share with its distance from the probe, as the routing APIs return it. */
export interface PlacedShare extends CityShare {
  km: number | null;
}

/** Extra distance beyond a location's best PoP that counts as rerouted. */
export const REROUTE_KM = 500;

export interface PlanRerouteStats {
  plan: string;
  /** Share of probes served from the location's best (closest observed) city. */
  bestShare: number;
  /** Share served more than REROUTE_KM farther than the best city. */
  reroutedShare: number;
  /** Median extra latency of rerouted probes vs the same location's best city, in ms. */
  medianExtraMs: number | null;
  splitCount: number;
  locationCount: number;
}

/**
 * Rerouting per plan, judged against each location's best PoP: the closest city any
 * plan served it from in the window. Raw distance would count unavoidable distance
 * (LIM has no PoP nearer than SCL) as rerouting.
 */
export function rerouteStats(byPlan: Record<string, Map<string, PlacedShare[]> | null>): PlanRerouteStats[] {
  const best = new Map<string, { iata: string; km: number; medianByPlan: Map<string, number | null> }>();
  for (const byLocation of Object.values(byPlan)) {
    for (const [loc, shares] of byLocation ?? []) {
      for (const s of shares) {
        if (s.iata === '?' || s.km == null) continue;
        const cur = best.get(loc);
        if (!cur || s.km < cur.km) best.set(loc, { iata: s.iata, km: s.km, medianByPlan: new Map() });
      }
    }
  }
  // Each plan's latency at the best city, where that plan used it.
  for (const [plan, byLocation] of Object.entries(byPlan)) {
    for (const [loc, shares] of byLocation ?? []) {
      const b = best.get(loc);
      const at = b && shares.find((s) => s.iata === b.iata);
      if (b && at) b.medianByPlan.set(plan, at.medianMs);
    }
  }
  return Object.entries(byPlan).map(([plan, byLocation]) => {
    let total = 0, atBest = 0, rerouted = 0, split = 0, locations = 0;
    const extras: { value: number; weight: number }[] = [];
    for (const [loc, shares] of byLocation ?? []) {
      const b = best.get(loc);
      const known = shares.filter((s) => s.iata !== '?');
      if (!b || !known.length) continue;
      locations++;
      if (isSplit(shares)) split++;
      // Baseline latency: this plan at the best city, else the fastest plan that used it.
      const own = b.medianByPlan.get(plan);
      const others = [...b.medianByPlan.values()].filter((v): v is number => v != null);
      const baseline = own ?? (others.length ? Math.min(...others) : null);
      for (const s of known) {
        total += s.count;
        if (s.iata === b.iata) atBest += s.count;
        if (s.km != null && s.km - b.km > REROUTE_KM) {
          rerouted += s.count;
          if (s.medianMs != null && baseline != null) extras.push({ value: s.medianMs - baseline, weight: s.count });
        }
      }
    }
    return {
      plan,
      bestShare: total ? atBest / total : 0,
      reroutedShare: total ? rerouted / total : 0,
      medianExtraMs: weightedMedian(extras),
      splitCount: split,
      locationCount: locations,
    };
  });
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

export interface ColoPlace { IATA: string; niceName?: string; lat?: number; long?: number }
export interface LocationPlace { locationName: string; locationLatitude: number; locationLongitude: number }

/** Adds each city's distance from the probe (km, rounded) to its shares. */
export function placeShares(shares: CityShare[], loc: LocationPlace | undefined, coloByIATA: Map<string, ColoPlace>): (PlacedShare & { name: string | null })[] {
  return shares.map((s) => {
    const colo = s.iata === '?' ? undefined : coloByIATA.get(s.iata);
    const km = colo?.lat != null && colo?.long != null && loc?.locationLatitude != null
      ? Math.round(distanceKm(loc.locationLatitude, loc.locationLongitude, colo.lat, colo.long))
      : null;
    return { ...s, km, name: colo?.niceName ?? null };
  });
}

export interface RerouteRow {
  location: string;
  best: PlacedShare;
  /** This plan's share at the best city (0 when it never used it). */
  atBest: number;
  /** The biggest city this plan used instead of the best one. */
  movedTo: PlacedShare | null;
  /** movedTo's median latency minus the best city's (this plan's, else the fastest plan's). */
  extraMs: number | null;
  extraKm: number | null;
}

/** A city at least this much farther than the nearest PoP counts as a move worth listing. */
export const ROW_MOVE_KM = 250;

/**
 * For one plan, the locations that sent at least 5% of their traffic more than
 * ROW_MOVE_KM farther than their nearest PoP (the closest city any plan used),
 * worst first. Moves between near-equal neighbours (Detroit: Toronto vs Chicago)
 * are not rerouting and are left out.
 */
export function rerouteRows(
  planKey: string,
  allPlans: Record<string, Record<string, PlacedShare[]> | null | undefined>,
  locations: string[],
): RerouteRow[] {
  const rows: RerouteRow[] = [];
  for (const location of locations) {
    let best: PlacedShare | null = null;
    const medianAtBest: number[] = [];
    for (const plan of Object.values(allPlans)) {
      for (const s of plan?.[location] ?? []) {
        if (s.iata !== '?' && s.km != null && (!best || s.km < best.km!)) best = s;
      }
    }
    const own = allPlans[planKey]?.[location]?.filter((s) => s.iata !== '?');
    if (!best || !own?.length) continue;
    for (const plan of Object.values(allPlans)) {
      const at = plan?.[location]?.find((s) => s.iata === best!.iata);
      if (at?.medianMs != null) medianAtBest.push(at.medianMs);
    }
    const ownTotal = own.reduce((a, s) => a + s.share, 0);
    const atBestShare = (own.find((s) => s.iata === best!.iata)?.share ?? 0) / (ownTotal || 1);
    const far = own.filter((s) => s.km != null && s.km - best!.km! > ROW_MOVE_KM);
    const farShare = far.reduce((a, s) => a + s.share, 0) / (ownTotal || 1);
    if (farShare < 1 - SPLIT_THRESHOLD) continue;
    const movedTo = far.sort((a, b) => b.share - a.share)[0] ?? null;
    const ownAtBest = own.find((s) => s.iata === best!.iata)?.medianMs;
    const baseline = ownAtBest ?? (medianAtBest.length ? Math.min(...medianAtBest) : null);
    rows.push({
      location,
      best,
      atBest: atBestShare,
      movedTo,
      extraMs: movedTo?.medianMs != null && baseline != null ? Math.round(movedTo.medianMs - baseline) : null,
      extraKm: movedTo?.km != null && best.km != null ? movedTo.km - best.km : null,
    });
  }
  return rows.sort((a, b) => a.atBest - b.atBest);
}
