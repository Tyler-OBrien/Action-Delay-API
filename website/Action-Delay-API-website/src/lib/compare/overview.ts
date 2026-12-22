// Fleet-level summaries for the /delay and /ai listing pages.
//
// Everything here is built server-side from fixed specs — the client never
// sends one — and runs through the same validateSpec/runCompare path as the
// comparison explorer, so the catalog stays the only source of identifiers.
//
// Two honesty notes, matching facts.ts:
//  - Per-job "median (24h)" is the median of 30-minute bucket medians, not the
//    median over every run. Close, cheaper, and stable to render.
//  - Fleet numbers are real merged quantiles within each bucket: the series
//    filters on jobs without grouping by them, so ClickHouse merges their
//    digests (see buildQuery in gql.ts).

import { quantile } from "./facts";
import { runCompare, type CompareSeries } from "./gql";
import { validateSpec, type CompareSpec, type CompareSeriesSpec } from "./spec";

export type OverviewKind = "delay" | "ai" | "perf";

interface KindConfig {
  family: string;
  metric: string;
  errFamily: string;
}

const KINDS: Record<OverviewKind, KindConfig> = {
  delay: { family: "workersDelay", metric: "runLength", errFamily: "apiErrors" },
  // AI run_length is the constant 1 (see catalog.ts), so latency is the signal.
  ai: { family: "ai", metric: "averageResponseLatency", errFamily: "apiErrorsAi" },
  // Only /api/digest reads this one, per job: perf jobs measure unlike things (an 8 ms cached
  // read, a 356 ms upload), so its pooled fleet numbers mean nothing.
  perf: { family: "perf", metric: "averageResponseLatency", errFamily: "apiErrorsPerf" },
};

/** The kinds /api/overview serves. */
export function isOverviewKind(v: unknown): v is "delay" | "ai" {
  return v === "delay" || v === "ai";
}

export interface OverviewJob {
  median: number | null;
  p90: number | null;
  p99: number | null;
  /** Typical value over the previous six days, for the trend baseline. */
  baseline: number | null;
  /** Percent change of the last day against `baseline`. */
  trendPercent: number | null;
  errors24h: number;
  /** 6-hour medians over 7 days, oldest first. */
  spark: number[];
}

export interface OverviewPayload {
  kind: OverviewKind;
  generatedAt: string;
  fleet: { median: number | null; p90: number | null; trendPercent: number | null; spark: number[] };
  jobs: Record<string, OverviewJob>;
  /** Fleet median for each UTC hour of the day over 7 days, index = UTC hour. */
  hourOfDay: (number | null)[];
  /** Some query failed and its section is missing. */
  partial: boolean;
  warnings: string[];
}

export interface OverviewContext {
  /** Jobs to report individually. `null` means every job the family has data for. */
  jobs: string[] | null;
  /**
   * Jobs pooled into the fleet numbers, when that must be narrower than `jobs`
   * (e.g. only true propagation jobs on /delay). Defaults to `jobs`.
   */
  aggregateJobs?: string[] | null;
  /** Leave out the 7-day hourly query (only the listing pages' time-of-day strip reads it). */
  skipHourly?: boolean;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function range(now: number, ms: number) {
  return { from: new Date(now - ms).toISOString(), to: new Date(now).toISOString() };
}

function jobFilter(jobs: string[] | null | undefined): Record<string, string[]> | undefined {
  return jobs ? { jobName: jobs } : undefined;
}

/** Every spec the overview runs, keyed by purpose. Each stays within the endpoint's 10 root fields. */
export function overviewSpecs(kind: OverviewKind, ctx: OverviewContext, now = Date.now()) {
  const k = KINDS[kind];
  const jf = jobFilter(ctx.jobs);
  const af = jobFilter(ctx.aggregateJobs === undefined ? ctx.jobs : ctx.aggregateJobs);
  const perJob = (op: CompareSeriesSpec["op"], family = k.family, metric = k.metric): CompareSeriesSpec =>
    ({ family, metric, op, groupBy: "jobName", ...(jf ? { filters: jf } : {}) });
  const fleet = (op: CompareSeriesSpec["op"]): CompareSeriesSpec =>
    ({ family: k.family, metric: k.metric, op, ...(af ? { filters: af } : {}) });

  // 24h at 30-minute buckets: the raw tier, so recent runs are all counted.
  const day: CompareSpec = {
    ...range(now, DAY), maxPoints: 48,
    series: [perJob("median"), perJob("p90"), perJob("p99"), perJob("count", k.errFamily, "errors"), fleet("median"), fleet("p90")],
  };
  // 7d at 6-hour buckets: the m30 rollup, for trend and sparkline.
  const week: CompareSpec = {
    ...range(now, 7 * DAY), maxPoints: 28,
    series: [perJob("median"), fleet("median")],
  };
  // 7d at 1-hour buckets, folded by hour of day for the time-of-day strip.
  const hourly: CompareSpec = {
    ...range(now, 7 * DAY), maxPoints: 168,
    series: [fleet("median")],
  };

  return { day, week, hourly };
}

function median(values: number[]): number | null {
  return quantile(values, 0.5);
}

function round(n: number | null): number | null {
  return n === null || !Number.isFinite(n) ? null : Math.round(n * 10) / 10;
}

function ys(s: CompareSeries | undefined, since = -Infinity, before = Infinity): number[] {
  return (s?.points ?? []).filter((p) => p.x >= since && p.x < before).map((p) => p.y);
}

function sum(values: number[]): number {
  return values.reduce((a, b) => a + b, 0);
}

/** Last day against the six before it, using the 6-hour series. */
function trend(s: CompareSeries | undefined, now: number): { baseline: number | null; trendPercent: number | null } {
  const recent = median(ys(s, now - DAY));
  const baseline = median(ys(s, -Infinity, now - DAY));
  if (recent === null || baseline === null || baseline === 0) return { baseline: round(baseline), trendPercent: null };
  return { baseline: round(baseline), trendPercent: round(((recent - baseline) / baseline) * 100) };
}

/** Series keyed by the dimension value they were grouped on, for one spec index. */
function byGroup(series: CompareSeries[], alias: string): Map<string, CompareSeries> {
  return new Map(series.filter((s) => s.key.startsWith(`${alias}:`)).map((s) => [s.groupValue ?? "", s]));
}

function single(series: CompareSeries[], alias: string): CompareSeries | undefined {
  return series.find((s) => s.key === alias);
}

type Runner = (spec: CompareSpec) => Promise<CompareSeries[]>;

export async function buildOverview(
  kind: OverviewKind,
  ctx: OverviewContext,
  endpoint: string,
  fetchImpl: typeof fetch = fetch,
  now = Date.now()
): Promise<OverviewPayload> {
  const specs = overviewSpecs(kind, ctx, now);
  const warnings: string[] = [];

  const run: Runner = async (spec) => {
    const checked = validateSpec(spec);
    if (checked.ok === false) throw new Error(`overview spec rejected: ${checked.errors.join("; ")}`);
    const result = await runCompare(checked.spec, endpoint, fetchImpl);
    warnings.push(...result.warnings);
    return result.series;
  };

  const settled = await Promise.allSettled([run(specs.day), run(specs.week), ctx.skipHourly ? Promise.resolve([]) : run(specs.hourly)]);
  const partial = settled.some((r) => r.status === "rejected");
  const [day, week, hourly] = settled.map((r, i) => {
    if (r.status === "fulfilled") return r.value;
    warnings.push(`${["daily", "weekly", "hourly"][i]} query failed: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`);
    return null;
  });
  if (!day && !week) throw new Error(warnings.join("; ") || "overview queries failed");

  const med = byGroup(day ?? [], "s0"), p90 = byGroup(day ?? [], "s1"), p99 = byGroup(day ?? [], "s2");
  const errs = byGroup(day ?? [], "s3"), weekly = byGroup(week ?? [], "s0");

  const names = new Set([...(ctx.jobs ?? []), ...med.keys(), ...weekly.keys()]);
  names.delete("");
  const jobs: Record<string, OverviewJob> = {};
  for (const name of names) {
    const w = weekly.get(name);
    jobs[name] = {
      median: round(median(ys(med.get(name)))),
      p90: round(median(ys(p90.get(name)))),
      p99: round(median(ys(p99.get(name)))),
      ...trend(w, now),
      errors24h: sum(ys(errs.get(name))),
      spark: ys(w).map((y) => round(y)!),
    };
  }

  const fleetWeek = single(week ?? [], "s1");
  const byHour: number[][] = Array.from({ length: 24 }, () => []);
  for (const p of single(hourly ?? [], "s0")?.points ?? []) byHour[new Date(p.x).getUTCHours()].push(p.y);

  return {
    kind,
    generatedAt: new Date(now).toISOString(),
    fleet: {
      median: round(median(ys(single(day ?? [], "s4")))),
      p90: round(median(ys(single(day ?? [], "s5")))),
      trendPercent: trend(fleetWeek, now).trendPercent,
      spark: ys(fleetWeek).map((y) => round(y)!),
    },
    jobs,
    hourOfDay: byHour.map((values) => round(median(values))),
    partial,
    warnings: [...new Set(warnings)],
  };
}
