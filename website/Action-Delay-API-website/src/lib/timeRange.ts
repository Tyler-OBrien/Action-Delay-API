// One time range shared by every graph on a job detail page, driven by the
// selector in the job info strip.
//
// Islands can be bundled separately, so the state lives on `window` and changes
// are broadcast with a DOM event rather than held in a module variable. The URL
// (?range=7d or ?from=&to=) mirrors it, so a link reproduces the view.

import { useEffect } from 'preact/hooks';
import { count } from './statistics';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The same "All data" floor the graphs already use. */
export const ALL_DATA_START = new Date(2023, 7).getTime();

export const RANGE_PRESETS = [
  { key: '30m', label: 'Last 30 minutes', ms: 30 * MINUTE },
  { key: '6h', label: 'Last 6 hours', ms: 6 * HOUR },
  { key: '24h', label: 'Last 24 hours', ms: DAY },
  { key: '72h', label: 'Last 72 hours', ms: 3 * DAY },
  { key: '7d', label: 'Last 7 days', ms: 7 * DAY },
  { key: '14d', label: 'Last 14 days', ms: 14 * DAY },
  { key: '30d', label: 'Last 30 days', ms: 30 * DAY },
  { key: '90d', label: 'Last 3 months', ms: 90 * DAY },
  { key: '1y', label: 'Last year', ms: 360 * DAY },
  // Graphs treat Number.MAX_VALUE as "everything since ALL_DATA_START".
  { key: 'all', label: 'All data', ms: Number.MAX_VALUE },
];

export type SharedRange = { preset: string } | { from: number; to: number };

export const DEFAULT_RANGE: { preset: string } = { preset: '24h' };

const EVENT = 'adp:time-range';
/** Matches the graphs' own zoom guard: anything narrower is a stray click. */
const MIN_CUSTOM_MS = 5 * MINUTE;

const store = () => window as unknown as { __adpTimeRange?: SharedRange };

export function isCustom(range: SharedRange): range is { from: number; to: number } {
  return 'from' in range;
}

export function presetMs(key: string): number {
  return RANGE_PRESETS.find((p) => p.key === key)?.ms ?? DAY;
}

function fromUrl(): SharedRange | null {
  const params = new URLSearchParams(window.location.search);
  const from = Number(params.get('from')), to = Number(params.get('to'));
  if (Number.isFinite(from) && Number.isFinite(to) && from > 0 && to - from >= MIN_CUSTOM_MS) return { from, to };
  const preset = params.get('range');
  return preset && RANGE_PRESETS.some((p) => p.key === preset) ? { preset } : null;
}

function toUrl(range: SharedRange) {
  const url = new URL(window.location.href);
  url.searchParams.delete('range');
  url.searchParams.delete('from');
  url.searchParams.delete('to');
  if (isCustom(range)) {
    url.searchParams.set('from', String(Math.round(range.from)));
    url.searchParams.set('to', String(Math.round(range.to)));
  } else if (range.preset !== DEFAULT_RANGE.preset) {
    url.searchParams.set('range', range.preset);
  }
  history.replaceState(history.state, '', url);
}

export function getSharedRange(): SharedRange {
  if (typeof window === 'undefined') return DEFAULT_RANGE;
  const w = store();
  if (!w.__adpTimeRange) w.__adpTimeRange = fromUrl() ?? DEFAULT_RANGE;
  return w.__adpTimeRange;
}

export function setSharedRange(range: SharedRange) {
  if (isCustom(range) && range.to - range.from < MIN_CUSTOM_MS) return;
  const current = getSharedRange();
  if (JSON.stringify(current) === JSON.stringify(range)) return;
  store().__adpTimeRange = range;
  toUrl(range);
  count('Time range', { range: isCustom(range) ? 'custom' : range.preset });
  // Deferred: a zoom publishes from inside Plotly's relayout handler, and redrawing every
  // graph synchronously there purges charts Plotly is still finishing.
  setTimeout(() => window.dispatchEvent(new CustomEvent(EVENT)), 0);
}

export function subscribeSharedRange(listener: () => void): () => void {
  window.addEventListener(EVENT, listener);
  return () => window.removeEventListener(EVENT, listener);
}

function shortStamp(ms: number): string {
  const d = new Date(ms);
  return `${d.toLocaleString('default', { month: 'short' })} ${d.getDate()} ${d.toLocaleTimeString('default', { hour: '2-digit', minute: '2-digit' })}`;
}

export function rangeLabel(range: SharedRange): string {
  if (isCustom(range)) return `${shortStamp(range.from)} → ${shortStamp(range.to)}`;
  return RANGE_PRESETS.find((p) => p.key === range.preset)?.label ?? RANGE_PRESETS[2].label;
}

/** The range as part of a sentence: "last 24 hours". */
export const rangeWords = (range: SharedRange) => (isCustom(range) ? rangeLabel(range) : rangeLabel(range).toLowerCase());

/** The graphs' existing state shape: a preset in ms, or "custom" plus {min, max}. */
export interface GraphRangeState {
  timeRange: number | 'custom';
  custom: { min: number; max: number } | null;
  label: string | null;
}

export function toGraphState(range: SharedRange): GraphRangeState {
  return isCustom(range)
    ? { timeRange: 'custom', custom: { min: range.from, max: range.to }, label: rangeLabel(range) }
    : { timeRange: presetMs(range.preset), custom: null, label: null };
}

/** Initial graph state: the shared range when synced, otherwise the graph's own default. */
export function initialGraphState(shared: boolean | undefined, defaultMs: number): GraphRangeState {
  if (shared && typeof window !== 'undefined') return toGraphState(getSharedRange());
  return { timeRange: defaultMs, custom: null, label: null };
}

/** Keeps a graph's local range state following the shared range while `shared` is set. */
export function useSharedRangeSync(shared: boolean | undefined, apply: (state: GraphRangeState) => void) {
  useEffect(() => {
    if (!shared) return;
    // Initial state already came from initialGraphState, so only follow changes.
    return subscribeSharedRange(() => apply(toGraphState(getSharedRange())));
  }, [shared]);
}

/** The concrete [start, end] in ms for a shared range, with "All data" starting at ALL_DATA_START. */
export function resolveRange(range: SharedRange, now = Date.now()): { start: number; end: number } {
  if (isCustom(range)) return { start: range.from, end: range.to };
  const ms = presetMs(range.preset);
  return { start: ms === Number.MAX_VALUE ? ALL_DATA_START : now - ms, end: now };
}
