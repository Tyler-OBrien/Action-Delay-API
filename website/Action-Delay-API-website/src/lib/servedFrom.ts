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
  opts: { hours?: number; maxPoints: number; locationName?: string },
  now = Date.now(),
): Promise<ProbePoint[] | null> {
  const from = new Date(now - (opts.hours ?? 24) * HOUR).toISOString();
  const to = new Date(now).toISOString();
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
