// Axis and value formatting decisions for the comparison chart.
//
// Separate from CompareGraph.jsx so it can be tested without pulling in Plotly:
// the log-scale rule has a failure mode that is silent on screen (points vanish
// rather than erroring), so it needs a test that can actually run.

export interface PlottedSeries {
  unit?: string;
  points: { x: number; y: number }[];
}

/**
 * Ratio between the largest and smallest series median.
 *
 * Medians rather than raw extremes, so a single outlier bucket cannot flip the
 * whole axis into log mode.
 */
export function seriesSpread(series: PlottedSeries[]): number {
  const medians: number[] = [];
  for (const s of series) {
    const ys = s.points.map((p) => p.y).filter((y) => Number.isFinite(y)).sort((a, b) => a - b);
    if (!ys.length) continue;
    const mid = ys.length >> 1;
    medians.push(ys.length % 2 ? ys[mid] : (ys[mid - 1] + ys[mid]) / 2);
  }
  if (medians.length < 2) return 1;
  const lo = Math.min(...medians);
  const hi = Math.max(...medians);
  return lo > 0 ? hi / lo : Infinity;
}

export const LOG_SPREAD_THRESHOLD = 20;

/**
 * Should the y-axis be logarithmic?
 *
 * Some comparisons are legitimately orders of magnitude apart: Workers delay
 * spans 119x because a cron is pinned at 60s while a WfP deploy is half a
 * second, and SSL spans 176x because certificate renewal takes 20 minutes. On a
 * linear axis the big series pins the top and the rest are a flat line on the
 * floor.
 *
 * Never with a non-positive value present. Plotly drops those points silently on
 * a log axis, and they are real data: error counts are legitimately zero in
 * quiet buckets, and some datasets contain legitimate zero measurements.
 */
export function useLogScale(series: PlottedSeries[]): boolean {
  const all = series.flatMap((s) => s.points.map((p) => p.y)).filter((y) => Number.isFinite(y));
  if (all.length === 0) return false;
  if (all.some((y) => y <= 0)) return false;
  return seriesSpread(series) > LOG_SPREAD_THRESHOLD;
}

export interface Tick { value: number; text: string }

const MS_STEPS: [number, string][] = [[3600000, 'h'], [60000, 'min'], [1000, 's'], [1, 'ms']];
const KB_STEPS: [number, string][] = [[1024 * 1024, 'GiB'], [1024, 'MiB'], [1, 'KiB']];

/** The unit an axis up to `max` is written in, and how much of it is 1. */
function axisUnit(max: number, unit?: string): [number, string] {
  const fits = ([size]: [number, string]) => max >= size;
  if (unit === 'ms') return MS_STEPS.find(fits) ?? [1, 'ms'];
  if (unit === 'kb') return KB_STEPS.find(fits) ?? [1, 'KiB'];
  if (unit === 'kbps') { const [size, name] = KB_STEPS.find(fits) ?? [1, 'KiB']; return [size, `${name}/s`]; }
  return [1, (UNIT_SUFFIX[unit ?? ''] ?? '').trim()];
}
const tick = (value: number, size: number, name: string): Tick =>
  ({ value, text: value === 0 ? '0' : `${(value / size).toLocaleString('en-US', { maximumFractionDigits: 3 })} ${name}`.trim() });

/** Round values from 0 to just past `max`, in at most `count` steps. `whole` is for things that can't be halved. */
export function roundTicks(max: number, unit: string | undefined, count: number, whole = false): Tick[] {
  const [size, name] = axisUnit(max, unit);
  const top = max > 0 ? max / size : 1, rough = top / count, power = 10 ** Math.floor(Math.log10(rough));
  let step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= rough * (1 - 1e-9))!;
  if (whole) step = Math.max(1, Math.ceil(step));
  // The small part is for steps like 0.1, which don't add up exactly.
  const steps = Math.max(1, Math.ceil(top / step - 1e-9));
  return Array.from({ length: steps + 1 }, (_, i) => tick(Number((i * step).toPrecision(12)) * size, size, name));
}

/** For a log axis, where 0 doesn't exist: 10 ms, 100 ms, 1 s, 10 s, 1 min and so on, with values between when that leaves too few. */
export function logTicks(min: number, max: number, unit?: string): Tick[] {
  const minutes = [1, 10, 60, 600].map((n) => n * 60000);
  const tens = unit === 'ms' ? [1, 10, 100, 1000, 10000, ...minutes] : Array.from({ length: 13 }, (_, i) => 10 ** (i - 3));
  const between = tens.flatMap((n) => (unit === 'ms' && n >= 10000 ? (n === 10000 ? [n, n * 3] : [n, n * 2, n * 5]) : [n, n * 2, n * 5]));
  const inside = (list: number[]) => list.filter((n) => n >= min / 1.3 && n <= max * 1.3);
  return (inside(tens).length > 2 ? inside(tens) : inside(between)).map((n) => tick(n, ...axisUnit(n, unit)));
}

export function formatMs(ms: number): string {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return String(ms);
  if (ms < 1000) return ms.toFixed(0) + " ms";
  const seconds = ms / 1000;
  if (seconds < 60) return seconds.toFixed(2) + " s";
  const minutes = seconds / 60;
  if (minutes < 60) return minutes.toFixed(2) + " min";
  return (minutes / 60).toFixed(2) + " h";
}

/**
 * yabs reports sizes and throughput in kilobytes — the columns are bare UInt32
 * with no unit, and the magnitudes settle it (a `ram` of 12514296 is 11.9 GiB,
 * not 11.9 TiB). Printed raw they are unreadable seven-digit numbers.
 */
export function formatKb(kb: number, perSecond: boolean): string {
  const suffix = perSecond ? "/s" : "";
  if (!Number.isFinite(kb)) return String(kb);
  if (kb >= 1024 * 1024) return `${(kb / 1024 / 1024).toFixed(1)} GiB${suffix}`;
  if (kb >= 1024) return `${(kb / 1024).toFixed(1)} MiB${suffix}`;
  return `${kb.toFixed(0)} KiB${suffix}`;
}

const UNIT_SUFFIX: Record<string, string> = { count: "", iops: " IOPS", mhz: " MHz", score: "" };

export function formatValue(value: number | null, unit?: string): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  if (unit === "ms") return formatMs(value);
  if (typeof value !== "number" || !Number.isFinite(value)) return String(value);
  if (unit === "kb") return formatKb(value, false);
  if (unit === "iops") return `${value.toLocaleString("en-US", { maximumFractionDigits: 2 })} IOPS`;
  if (unit === "kbps") return formatKb(value, true);
  const rounded = Math.abs(value) >= 100 ? value.toFixed(0) : value.toFixed(2);
  return `${rounded}${UNIT_SUFFIX[unit ?? ""] ?? ""}`;
}

export function rawValue(value: number | null, unit?: string): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const suffix: Record<string, string> = { iops: "IOPS", ms: "ms", kb: "KB", kbps: "KB/s", mhz: "MHz", count: "count", score: "score" };
  return `${value.toLocaleString("en-US", { maximumFractionDigits: 12 })} ${suffix[unit ?? ""] ?? ""}`.trim();
}
