// Data for the GraphQL-backed sections on job detail pages (percentiles, locations,
// time of day). Everything goes through /api/compare, so validateSpec() is still
// the only way a query reaches adp-proxy.

import { useEffect, useState } from 'preact/hooks';
import { LIMITS } from './compare/catalog';
import type { CompareSeries } from './compare/gql';
import type { CompareSeriesSpec } from './compare/spec';
import { getSharedRange, resolveRange, subscribeSharedRange, type SharedRange } from './timeRange';

export type InsightKind = 'job' | 'perf' | 'ai';

interface InsightSource {
  family: string;
  metric: string;
  locFamily: string;
  locMetric: string;
  /** What the job-level metric measures, for titles. */
  noun: string;
}

/**
 * Job-level and per-location families for each detail page. AI run_length is a
 * constant 1 and perf jobs only record latency, so those use latency columns.
 */
export const INSIGHT_SOURCES: Record<InsightKind, InsightSource> = {
  job: { family: 'workersDelay', metric: 'runLength', locFamily: 'workersDelayLocations', locMetric: 'runLength', noun: 'Job time' },
  perf: { family: 'perf', metric: 'averageResponseLatency', locFamily: 'perfLocations', locMetric: 'responseLatency', noun: 'Latency' },
  ai: { family: 'ai', metric: 'averageResponseLatency', locFamily: 'aiLocations', locMetric: 'responseLatency', noun: 'Latency' },
};

const DAY = 24 * 60 * 60 * 1000;
/** validateSpec rejects spans over LIMITS.maxSpanDays, so "All data" is trimmed to fit. */
const MAX_SPAN_MS = (LIMITS.maxSpanDays - 1) * DAY;

export function specWindow(range: SharedRange, now = Date.now()): { from: string; to: string } {
  const { start, end } = resolveRange(range, now);
  return { from: new Date(Math.max(start, end - MAX_SPAN_MS)).toISOString(), to: new Date(end).toISOString() };
}

export async function queryCompare(spec: {
  from: string; to: string; maxPoints: number; series: CompareSeriesSpec[];
}): Promise<CompareSeries[]> {
  const resp = await fetch('/api/compare', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ spec }),
  });
  if (!resp.ok) throw new Error(`compare returned HTTP ${resp.status}`);
  return (await resp.json()).series ?? [];
}

/** The page's shared range, re-rendering when the selector or a zoom changes it. */
export function useSharedRange(): SharedRange {
  const [range, setRange] = useState(getSharedRange);
  useEffect(() => subscribeSharedRange(() => setRange(getSharedRange())), []);
  return range;
}

export function medianOf(values: number[]): number | null {
  const v = values.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
}

export interface Reliability {
  total: { ok: number; total: number };
  locations: Record<string, { ok: number; total: number }>;
}

/** Kinds whose probes report Success/Failure (delay probes report deploy states instead). */
export const RELIABILITY_KINDS: InsightKind[] = ['ai', 'perf'];

const reliabilityRequests = new Map<string, Promise<Reliability | null>>();

/**
 * Probe success counts for a job over the shared range, from /api/job-reliability.
 * One request per job+window is shared by every section on the page that asks.
 * undefined while loading, null when unavailable (or the kind has no run status).
 */
export function useReliability(jobName: string, kind: InsightKind): Reliability | null | undefined {
  const range = useSharedRange();
  const [data, setData] = useState<Reliability | null | undefined>(undefined);
  useEffect(() => {
    if (!RELIABILITY_KINDS.includes(kind)) { setData(null); return; }
    let alive = true;
    setData(undefined);
    const { from, to } = specWindow(range);
    const url = `/api/job-reliability?kind=${kind}&job=${encodeURIComponent(jobName)}&from=${Date.parse(from)}&to=${Date.parse(to)}`;
    if (!reliabilityRequests.has(url)) {
      reliabilityRequests.set(url, fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null));
    }
    reliabilityRequests.get(url)!.then((body) => { if (alive) setData(body?.total ? body : null); });
    return () => { alive = false; };
  }, [jobName, kind, range]);
  return data;
}

export const successShare = (c: { ok: number; total: number } | undefined): number | null =>
  c && c.total ? c.ok / c.total : null;
