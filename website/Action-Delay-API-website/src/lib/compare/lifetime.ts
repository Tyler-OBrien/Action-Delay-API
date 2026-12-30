import type { CompareSpec } from './spec';
import type { CompareResult, CompareSeries } from './gql';
import { runCompare } from './gql';
import { sourceLabel } from './labels';
import { measurement } from './measurement';

export interface LifetimeSummary {
  sourceId: string;
  label: string;
  /** Per connection, over the whole window. Unlike the lifetimes this counts connections that are still open. */
  dropsPerDay: number | null;
  /** The same for each UTC day; empty when the window isn't whole days. */
  days: { x: number; drops: number }[];
  medianDuration: number | null;
  p10Duration: number | null;
  p90Duration: number | null;
  /** Where a provider has a limit, this is it: exactly 24 h at Bunny and Google. */
  maxDuration: number | null;
  count: number;
  lastReportedAt: string | null;
}
export function isLifetime(spec: CompareSpec | null): boolean {
  return !!spec && spec.series.length === 1 && spec.series[0].family === 'websocketMonitoring' &&
    spec.series[0].metric === 'duration' && spec.series[0].op === 'median' && spec.series[0].groupBy === 'source';
}
async function query(endpoint: string, query: string, variables: object, fetchImpl: typeof fetch) {
  const response = await fetchImpl(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query, variables }) });
  const body = await response.json();
  if (!response.ok || body.errors || !body.data) throw new Error('Lifetime query unavailable');
  return body.data;
}
/**
 * The same test straight to the server. It shows whether the server is what ends connections, but it has too few
 * endings for lifetimes, so it's reported next to the sources instead of as one, unless the comparison names it.
 */
const DIRECT = 'Direct';
const MINUTES_PER_DAY = 1440;
/** About half a day of 18 connections: a source that was just added says little, whether it shows 0 or 20. */
const MIN_CONNECTION_DAYS = 10;
/** Each point sums up `count` minutes of one source's connections. Null until there is enough to go by. */
export function dropsPerDay(points: { count: number; avgSessionsended: number; avgConnections: number }[]): number | null {
  let ended = 0, open = 0;
  for (const p of points) { ended += p.count * p.avgSessionsended; open += p.count * p.avgConnections; }
  return open >= MIN_CONNECTION_DAYS * MINUTES_PER_DAY ? ended / open * MINUTES_PER_DAY : null;
}
/** Each day on its own. A day watched for less than a quarter of the fullest one says too little: one drop would look like many. */
export function dropsEachDay(points: { time: string; count: number; avgSessionsended: number; avgConnections: number }[]): { x: number; drops: number }[] {
  const days = points.map(p => ({ x: Date.parse(p.time), ended: p.count * p.avgSessionsended, open: p.count * p.avgConnections }));
  const fullest = Math.max(0, ...days.map(d => d.open));
  return days.filter(d => d.open > 0 && d.open >= fullest / 4).map(d => ({ x: d.x, drops: d.ended / d.open * MINUTES_PER_DAY })).sort((a, b) => a.x - b.x);
}
export async function runLifetime(spec: CompareSpec, endpoint: string, fetchImpl: typeof fetch = fetch) {
  const s = spec.series[0];
  const variables = { from: spec.from, to: spec.to, source: s.filters?.source, closecode: s.filters?.closecode };
  const args = '($from: Time!, $to: Time!, $source: [String!], $closecode: [String!])';
  const filters = 'from: $from, to: $to, source: $source, closecode: $closecode';
  const addDirect = !!variables.source && !variables.source.includes(DIRECT);
  const withDirect = { ...variables, source: addDirect ? [...variables.source!, DIRECT] : variables.source };
  // One point a day. A window that isn't whole days gets another width, so only its totals are used.
  const windowDays = Math.max(1, Math.ceil((Date.parse(spec.to) - Date.parse(spec.from)) / 86_400_000));
  const [daily, summary, minutes] = await Promise.allSettled([
    query(endpoint, `query LifetimeDaily${args} { daily: websocketMonitoring(${filters}, daily: true) { tier intervalMinutes points { time source medianDuration count } } }`, variables, fetchImpl),
    // The summary has no maximum. The other field can split the window in two, which a maximum survives and a p99 wouldn't.
    query(endpoint, `query LifetimeSummary${args} { summary: websocketMonitoringSummary(${filters}) { source medianDuration p10Duration p90Duration count lastReportedAt } longest: websocketMonitoring(${filters}, maxPoints: 1) { points { source maxDuration } } }`, withDirect, fetchImpl),
    // The per-minute table has no close codes, so it can't answer for some of them only.
    s.filters?.closecode ? null : query(endpoint, `query Drops($from: Time!, $to: Time!, $source: [String!]) { minutes: websocketMonitoringMinute(from: $from, to: $to, source: $source, maxPoints: ${windowDays}) { intervalMinutes points { time source count avgSessionsended avgConnections } } }`,
      { from: spec.from, to: spec.to, source: withDirect.source }, fetchImpl),
  ]);
  let compare: CompareResult;
  if (daily.status === 'fulfilled') {
    const raw = daily.value.daily;
    const sources = [...new Set<string>([...(s.filters?.source ?? []), ...raw.points.map((p: any) => p.source)])].sort();
    const series: CompareSeries[] = sources.map(sourceId => ({
      key: `s0:${sourceId}`, sourceId, label: sourceLabel(s.family, sourceId), unit: 'ms', direction: 'higher',
      ...measurement(s.family, s.metric, s.op, sourceId), intervalMinutes: 1440, tier: raw.tier,
      points: raw.points.filter((p: any) => p.source === sourceId && typeof p.medianDuration === 'number' && Number.isFinite(p.medianDuration))
        .map((p: any) => ({ x: Date.parse(p.time), y: p.medianDuration, reports: Number(p.count) }))
        .sort((a: any, b: any) => a.x - b.x),
    }));
    compare = { series, intervalMinutes: 1440, tiers: [raw.tier], warnings: [] };
  } else {
    compare = await runCompare(spec, endpoint, fetchImpl);
    compare.warnings.push('Daily lifetime reports are unavailable. Showing the available reporting periods.');
  }
  let lifetimeSummary: LifetimeSummary[] | null = null;
  let directDrops: number | null = null;
  if (summary.status === 'fulfilled') {
    const rows = summary.value.summary;
    const longest: any[] = summary.value.longest?.points ?? [];
    const minutePoints: any[] = (minutes.status === 'fulfilled' && minutes.value?.minutes?.points) || [];
    const wholeDays = minutes.status === 'fulfilled' && minutes.value?.minutes?.intervalMinutes === MINUTES_PER_DAY;
    const sources = [...new Set<string>([...compare.series.map(s => s.sourceId), ...rows.map((r: any) => r.source)])].sort();
    const summarize = (sourceId: string): LifetimeSummary => {
      const row = rows.find((r: any) => r.source === sourceId);
      const maxima = longest.filter(p => p.source === sourceId && Number.isFinite(p.maxDuration)).map(p => p.maxDuration);
      const own = minutePoints.filter(p => p.source === sourceId);
      return { dropsPerDay: dropsPerDay(own), days: wholeDays ? dropsEachDay(own) : [], p10Duration: row?.p10Duration ?? null, p90Duration: row?.p90Duration ?? null,
        maxDuration: maxima.length ? Math.max(...maxima) : null,
        sourceId, label: sourceLabel(s.family, sourceId), medianDuration: row?.medianDuration ?? null, count: Number(row?.count ?? 0), lastReportedAt: row?.lastReportedAt ?? null };
    };
    lifetimeSummary = sources.filter(id => !addDirect || id !== DIRECT).map(summarize);
    // No drops is only a result if Direct was being watched, which the per-minute table knows.
    const direct = addDirect ? summarize(DIRECT) : null;
    if (direct && direct.dropsPerDay !== null) directDrops = direct.count;
  }
  return { ...compare, lifetimeSummary, directDrops, lifetimeSummaryUnavailable: summary.status === 'rejected' };
}

export function formatLifetimeDuration(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return '—';
  if (ms < 60000) return ms < 1000 && ms > 0 ? `${Math.round(ms)} ms` : `${Number((ms / 1000).toFixed(1))} s`;
  const minutes = Math.round(ms / 60000);
  const hours = Math.floor(minutes / 60);
  if (hours >= 48) {
    const whole = Math.round(minutes / 60);
    return `${Math.floor(whole / 24)} d${whole % 24 ? ` ${whole % 24} h` : ''}`;
  }
  return hours ? `${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ''}` : `${minutes} min`;
}
