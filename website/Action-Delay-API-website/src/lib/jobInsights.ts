// Data for the GraphQL-backed sections on job detail pages (percentiles, locations,
// time of day). Everything goes through /api/compare, so validateSpec() is still
// the only way a query reaches adp-proxy.

import { useEffect, useState } from 'preact/hooks';
import { LIMITS } from './compare/catalog';
import type { CompareSeries } from './compare/gql';
import type { CompareSeriesSpec } from './compare/spec';
import { ALL_DATA_START, getSharedRange, isCustom, resolveRange, subscribeSharedRange, type SharedRange } from './timeRange';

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
  job: { family: 'workersDelay', metric: 'runLength', locFamily: 'workersDelayLocations', locMetric: 'runLength', noun: 'Delay' },
  perf: { family: 'perf', metric: 'averageResponseLatency', locFamily: 'perfLocations', locMetric: 'responseLatency', noun: 'Response time' },
  ai: { family: 'ai', metric: 'averageResponseLatency', locFamily: 'aiLocations', locMetric: 'responseLatency', noun: 'Response time' },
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

const starts = new Map<string, Promise<number>>();
/** The day a job's data begins, or yesterday if it began today. */
function dataStart(kind: InsightKind, jobName: string): Promise<number> {
  const key = `${kind} ${jobName}`;
  let start = starts.get(key);
  if (!start) {
    const { family, metric } = INSIGHT_SOURCES[kind], now = Date.now();
    start = queryCompare({
      from: new Date(ALL_DATA_START).toISOString(), to: new Date(now).toISOString(), maxPoints: Math.ceil((now - ALL_DATA_START) / DAY),
      series: [{ family, metric, op: 'median', label: 'start', filters: { jobName: [jobName] } }],
    }).then(([days]) => days?.points[0]?.x ?? now - DAY);
    start.catch(() => starts.delete(key));
    starts.set(key, start);
  }
  return start;
}

/** specWindow for one job. Its "All data" begins with its own data: a longer range has wider points, two weeks each since 2023. */
export async function jobWindow(range: SharedRange, kind: InsightKind, jobName: string): Promise<{ from: string; to: string }> {
  const window = specWindow(range);
  if (isCustom(range) || range.preset !== 'all') return window;
  const start = await dataStart(kind, jobName).catch(() => Date.parse(window.from));
  return { ...window, from: new Date(start).toISOString() };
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
