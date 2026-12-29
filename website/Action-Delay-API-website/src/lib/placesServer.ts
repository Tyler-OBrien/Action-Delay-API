// Server side of lib/places.ts.

import type { LocationInfo } from '../../models/cloudflare/locationinfo';
import { graphql, timeArgs } from './graphql';
import { cached } from './history';
import { middle } from './middle';
import type { JobKind, PlaceTime } from './places';
import { API_URL } from './site';

const MINUTE = 60_000, DAY = 24 * 60 * MINUTE;
/** Success is counted from single requests, which is too much to read for longer than this. */
const COUNTED_DAYS = 31;

const FAMILIES: Record<JobKind, { times: string; metric: string; requests?: string }> = {
  job: { times: 'workersDelayLocations', metric: 'RunLength' },
  perf: { times: 'perfLocations', metric: 'ResponseLatency', requests: 'perfProbes' },
  ai: { times: 'aiLocations', metric: 'ResponseLatency', requests: 'aiProbes' },
};

/** "Manila, Philippines" -> "Manila". */
export const cityOf = (name: string | null | undefined) => name?.split(',')[0] ?? '';

/** Every probe location by name, kept for five minutes. */
export async function knownPlaces(): Promise<Map<string, LocationInfo>> {
  const list = await cached<LocationInfo[]>('replay-locations', async () => {
    const response = await fetch(`${API_URL}/v2/locations`, { signal: AbortSignal.timeout(4000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return (await response.json()).data ?? null;
  });
  return new Map((list ?? []).map((l) => [l.locationName, l]));
}

type Row = { locationName: string | null } & Record<string, any>;

/** Slowest first. Null when there's nothing or it can't be read. `job` may be any text. */
export async function placeTimes(kind: JobKind, job: string, from: number, to: number): Promise<PlaceTime[] | null> {
  const step = to - from > 2 * DAY ? 60 * MINUTE : 5 * MINUTE;
  const start = Math.floor(from / step) * step, end = Math.ceil(to / step) * step;
  const { times, metric, requests } = FAMILIES[kind];
  return cached<PlaceTime[]>(`places/${kind}/${encodeURIComponent(job)}/${start}/${end}`, async () => {
    const name = JSON.stringify(job), counted = requests && end - start <= COUNTED_DAYS * DAY;
    // 50 points, not 48: a day is a few minutes longer than 24 hours here, and half-hour points come from a prepared table
    const [data, known] = await Promise.all([
      graphql<{ times: { points: Row[] }; requests?: { points: Row[] } }>(`{
        times: ${times}(${timeArgs(start, end)}, maxPoints:50, jobName:[${name}]) { points { locationName median${metric} p90${metric} } }
        ${counted ? `requests: ${requests}(${timeArgs(start, end)}, maxPoints:1, jobName:[${name}]) { points { locationName runStatus count } }` : ''}
      }`, 8000),
      knownPlaces(),
    ]);
    const found = new Map<string, { medians: number[]; p90s: number[]; ok: number; total: number }>();
    const at = (id: string) => found.get(id) ?? found.set(id, { medians: [], p90s: [], ok: 0, total: 0 }).get(id)!;
    for (const p of data.times.points) {
      if (!p.locationName || p[`median${metric}`] == null) continue;
      at(p.locationName).medians.push(p[`median${metric}`]);
      if (p[`p90${metric}`] != null) at(p.locationName).p90s.push(p[`p90${metric}`]);
    }
    for (const p of data.requests?.points ?? []) {
      if (!p.locationName || !p.count) continue;
      at(p.locationName).total += p.count;
      if (p.runStatus === 'Success') at(p.locationName).ok += p.count;
    }
    // A location's figure is the middle of its medians over the time asked for.
    const places = [...found].filter(([, f]) => f.medians.length).map(([id, f]): PlaceTime => {
      const l = known.get(id);
      return {
        id, city: cityOf(l?.friendlyLocationName) || id, region: l?.friendlyRegionName ?? null,
        lat: l?.locationLatitude ?? null, lon: l?.locationLongitude ?? null,
        median: middle(f.medians), p90: f.p90s.length ? middle(f.p90s) : null,
        ok: counted ? f.ok : null, total: counted ? f.total : null,
      };
    });
    return places.length ? places.sort((a, b) => b.median - a.median || a.city.localeCompare(b.city)) : null;
  });
}

/** What the page starts with: the last 24 hours, the graphs' own default. */
export const placeTimesToday = (kind: JobKind, job: string) => placeTimes(kind, job, Date.now() - DAY, Date.now());
