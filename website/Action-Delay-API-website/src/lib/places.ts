// How long each probe location usually waits in one job: the figures behind the map, the rows of dots and the table on
// job pages. Read on the server by placesServer.ts.

export type JobKind = 'job' | 'perf' | 'ai';

export interface PlaceTime {
  id: string;
  city: string;
  /** NA, EU, ... Null for a location that no longer exists, which has no position either. */
  region: string | null;
  lat: number | null;
  lon: number | null;
  median: number;
  p90: number | null;
  /** Requests that worked, and all of them. Null when they aren't counted. */
  ok: number | null;
  total: number | null;
}

/** Below this many locations, rows of dots say less than a plain table does. */
export const FEW = 10;

/** The value that `share` of them stay within. `sorted` is quickest first. */
export const within = (sorted: number[], share: number) => sorted[Math.max(0, Math.ceil(share * sorted.length) - 1)];

/** How far to move each dot off its line so that none overlap. `xs` in any order; the answer is in the same order. */
export function swarm(xs: number[], size: number): number[] {
  const placed: { x: number; y: number }[] = [], offsets = new Array<number>(xs.length);
  for (const i of xs.map((_, i) => i).sort((a, b) => xs[a] - xs[b])) {
    const x = xs[i], near = placed.filter((p) => x - p.x < size);
    const room = (y: number) => near.every((p) => (x - p.x) ** 2 + (y - p.y) ** 2 >= size * size - 0.01);
    const y = [0, ...near.flatMap((p) => {
      const step = Math.sqrt(size * size - (x - p.x) ** 2);
      return [p.y - step, p.y + step];
    })].sort((a, b) => Math.abs(a) - Math.abs(b)).find(room) ?? 0;
    placed.push({ x, y });
    offsets[i] = y;
  }
  return offsets;
}

export interface Success { ok: number; total: number; share: number }

export function successOf(places: PlaceTime[]): Success | null {
  let ok = 0, total = 0;
  for (const p of places) { ok += p.ok ?? 0; total += p.total ?? 0; }
  return total ? { ok, total, share: ok / total } : null;
}
export const placeShare = (p: PlaceTime) => (p.total ? (p.ok ?? 0) / p.total : null);

/** Rounded down, so "100%" always means every one of them. */
export const percent = (share: number) => (share === 1 ? '100%' : `${(Math.floor(share * 1000) / 10).toFixed(1)}%`);

/** Region -> its locations' names. */
export function placesByRegion(places: PlaceTime[] | null): Record<string, string[]> {
  const regions: Record<string, string[]> = {};
  for (const p of places ?? []) if (p.region) (regions[p.region] ??= []).push(p.id);
  return regions;
}
