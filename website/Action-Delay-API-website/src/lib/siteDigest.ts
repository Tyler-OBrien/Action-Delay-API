// The facts behind /digest: one small object covering Cloudflare propagation delay and routing
// (the two things the page is about), then Workers AI and Cloudflare performance, cut down to
// what stands out. The model that writes the summary is given this object and nothing else, so
// every figure it can quote was computed here, already formatted the way it should be quoted.

import { PROPAGATION_DELAY_JOBS } from '../data/jobCategories';
import type { OverviewJob, OverviewPayload } from './compare/overview';
import type { RoutingDigestFacts } from './routingDigest';

/** A job stands out when its last day is this far from its previous six, in percent and in ms. */
export const STANDOUT_PERCENT = 20;
const STANDOUT_MS = 10;
/**
 * Delay jobs get more room at the low end: propagation in under a few seconds is quick whatever
 * it was last week (811 ms to 1.2 s is +47% and still nothing), so a delay job only stands out,
 * or counts as having a slow run, once the figure itself reaches this.
 */
export const DELAY_FLOOR_MS = 3000;
/** Rows listed per list in the two secondary sections. */
const SECONDARY_ROWS = 3;
/** Errors in 24 hours before a job is worth naming for them (one or two a day is routine). */
const NOTABLE_ERRORS = 10;
const DAY = 24 * 60 * 60 * 1000;

/**
 * Each area's category, decided here rather than by the model, worst last:
 * - Cloudflare, Bunny and Google delay: an active incident or a failed latest run is a potential issue; a job
 *   slower than usual, one with errors, a single slow run, or an incident that ended in the last day
 *   makes it mostly healthy.
 * - Routing: a whole region abroad more than usual on some plan (verdictFor) is a potential issue;
 *   single unusual locations or failing probes make it mostly healthy.
 * - Workers AI and Cloudflare performance: mostly healthy when anything stands out, never worse.
 * Overall is the worse of Cloudflare delay and routing; the other areas don't move it.
 */
export const STATUSES = ['Healthy', 'Mostly healthy', 'Potential issues'] as const;
export type DigestStatus = (typeof STATUSES)[number];
const worst = (...s: (DigestStatus | undefined)[]): DigestStatus =>
  STATUSES[Math.max(0, ...s.map((x) => (x ? STATUSES.indexOf(x) : 0)))];

/** Routing's category, from the facts the routing digest already holds. */
export function routingStatus(routing: RoutingDigestFacts): DigestStatus {
  const plans = routing.rightNow.plans;
  if (plans.some((p) => Object.values(p.regions).some((r) => r.verdict !== 'normal'))) return 'Potential issues';
  return plans.some((p) => p.unusualCount > 0 || p.probesFailing.length > 0) ? 'Mostly healthy' : 'Healthy';
}

export interface DigestJob {
  jobName: string;
  internalJobName: string;
  lastRunTime?: string;
  lastRunLengthMs?: number;
  lastRunStatus?: string;
  currentRunTime?: string;
  currentRunLengthMs?: number;
  currentRunStatus?: string;
}
export interface DigestIncident {
  target: string;
  startedAt: string;
  endedAt: string | null;
  active: boolean;
  currentValue?: string;
  thresholdValue?: string;
}
export interface DelayInput { overview: OverviewPayload | null; jobs: DigestJob[]; incidents: DigestIncident[] | null }
export interface SiteDigestInput {
  routing: RoutingDigestFacts | null;
  /** Cloudflare's delay jobs. */
  delay: DelayInput;
  bunny?: DelayInput | null;
  google?: DelayInput | null;
  ai: OverviewPayload | null;
  perf: OverviewPayload | null;
}

/** A duration the way the summary should quote it: "532 ms", "2.4 s", "25.1 min", "3.2 h". */
export function duration(ms: number | null | undefined): string | undefined {
  if (ms == null || !Number.isFinite(ms)) return undefined;
  const one = (n: number) => String(Math.round(n * 10) / 10);
  if (Math.abs(ms) < 1000) return `${Math.round(ms)} ms`;
  if (Math.abs(ms) < 60_000) return `${one(ms / 1000)} s`;
  if (Math.abs(ms) < 3_600_000) return `${one(ms / 60_000)} min`;
  return `${one(ms / 3_600_000)} h`;
}

const utc = (iso: string | number) => `${new Date(iso).toISOString().slice(11, 16)} UTC`;
const text = (v: unknown, max = 120) => String(v ?? '').slice(0, max);

/**
 * Percent change of the last day's typical value against the six days before, when it is big
 * enough to mention. Worked out from the two figures the summary quotes, so they always agree
 * (the overview's own trendPercent uses coarser buckets for the last day and can differ).
 */
function change(job: OverviewJob, floorMs = 0): number | null {
  if (job.median == null || !job.baseline) return null;
  // Under the floor a slowdown doesn't matter; a speed-up from above it still shows.
  if (Math.max(job.median, job.baseline) < floorMs || (job.median > job.baseline && job.median < floorMs)) return null;
  const percent = ((job.median - job.baseline) / job.baseline) * 100;
  if (Math.abs(percent) < STANDOUT_PERCENT || Math.abs(job.median - job.baseline) < STANDOUT_MS) return null;
  return Math.round(percent);
}

const FINISHED = new Set(['Deployed', 'Errored', 'API_Error', 'Success', 'Failure']);
const FAILED = new Set(['Errored', 'API_Error', 'Failure']);

/** The slower jobs and the ones with errors, worst first, for a section that only gets a line. */
function secondary(overview: OverviewPayload | null, keep: (name: string) => boolean = () => true) {
  if (!overview) return undefined;
  const jobs = Object.entries(overview.jobs).filter(([name, j]) => keep(name) && j.median != null);
  const slower = jobs.map(([name, j]) => ({ name, j, c: change(j) })).filter((x) => x.c != null && x.c > 0).sort((a, b) => b.c! - a.c!);
  const errors = jobs.filter(([, j]) => j.errors24h >= NOTABLE_ERRORS).sort((a, b) => b[1].errors24h - a[1].errors24h);
  return {
    status: (slower.length || errors.length ? 'Mostly healthy' : 'Healthy') as DigestStatus,
    measured: jobs.length,
    slowerThanUsualCount: slower.length,
    slowerThanUsual: slower.slice(0, SECONDARY_ROWS).map(({ name, j, c }) => ({ name, typical: duration(j.median), usual: duration(j.baseline), changePercent: c })),
    withErrorsCount: errors.length,
    mostErrors: errors.slice(0, SECONDARY_ROWS).map(([name, j]) => ({ name, errorsIn24Hours: j.errors24h })),
  };
}

/** One provider's delay jobs: which stand out, its incidents, and its category. */
function delayFacts(
  input: DelayInput | null | undefined,
  now: number,
  opts: { about: string; propagation?: Set<string>; fleet?: boolean; maxRows?: number },
) {
  const overview = input?.overview;
  if (!input || !overview) return undefined;
  const byName = new Map(input.jobs.map((j) => [j.internalJobName, j]));
  const pooled = (name: string) => !opts.propagation || opts.propagation.has(name);

  // Every job is judged; only the ones with something to say are listed.
  const standouts = Object.entries(overview.jobs).flatMap(([name, j]) => {
    const job = byName.get(name);
    if (!job || j.median == null) return [];
    const c = change(j, DELAY_FLOOR_MS);
    // The newest finished run; a run still in flight only counts once it is already slow.
    const inFlight = !FINISHED.has(job.currentRunStatus ?? '');
    const run = inFlight ? { status: job.lastRunStatus, ms: job.lastRunLengthMs } : { status: job.currentRunStatus, ms: job.currentRunLengthMs };
    // One run in a hundred passes p99 by definition, so "slow" starts at twice that.
    const slowAt = j.p99 != null ? Math.max(2 * j.p99, DELAY_FLOOR_MS) : null;
    const slowNow = slowAt != null && run.ms != null && run.ms >= slowAt;
    const stuck = inFlight && slowAt != null && (job.currentRunLengthMs ?? 0) >= slowAt;
    const failed = FAILED.has(run.status ?? '');
    const errors = j.errors24h >= NOTABLE_ERRORS ? j.errors24h : undefined;
    if (c == null && !errors && !slowNow && !stuck && !failed) return [];
    return [{
      job: text(job.jobName),
      measures: !opts.propagation ? undefined : pooled(name) ? 'propagation delay' : 'other (not counted in the fleet numbers)',
      typicalLast24Hours: duration(j.median),
      usualPrevious6Days: duration(j.baseline),
      changePercent: c ?? undefined,
      p90Last24Hours: duration(j.p90),
      apiErrorsIn24Hours: errors,
      latestRun: failed ? `failed (${run.status})` : slowNow ? `slow: took ${duration(run.ms)}` : undefined,
      runInProgress: stuck ? `already at ${duration(job.currentRunLengthMs)}` : undefined,
      // Right-now problems first, then the biggest change.
      rank: (failed || slowNow || stuck ? 1000 : 0) + Math.abs(c ?? 0) + (pooled(name) ? 100 : 0),
    }];
  }).sort((a, b) => b.rank - a.rank).map(({ rank: _rank, ...rest }) => rest);

  const incidents = input.incidents;
  const active = (incidents ?? []).filter((i) => i.active);
  const ended = (incidents ?? []).filter((i) => !i.active && i.endedAt && Date.parse(i.endedAt) >= now - DAY);
  const incident = (i: DigestIncident) => ({
    target: text(i.target), started: utc(i.startedAt), ended: i.endedAt ? utc(i.endedAt) : undefined,
    value: i.currentValue ? text(i.currentValue, 40) : undefined, threshold: i.thresholdValue ? text(i.thresholdValue, 40) : undefined,
  });
  const status: DigestStatus = active.length || standouts.some((s) => s.latestRun?.startsWith('failed')) ? 'Potential issues'
    : ended.length || standouts.some((s) => (s.changePercent ?? 0) > 0 || s.apiErrorsIn24Hours || s.latestRun || s.runInProgress) ? 'Mostly healthy' : 'Healthy';

  return {
    status,
    about: opts.about,
    jobsMeasured: Object.keys(overview.jobs).length,
    // Only where the jobs are alike enough to pool.
    fleetTypical: opts.fleet ? duration(overview.fleet.median) : undefined,
    fleetP90: opts.fleet ? duration(overview.fleet.p90) : undefined,
    activeIncidents: incidents ? active.map(incident) : undefined,
    incidentsEndedInLast24Hours: incidents ? ended.map(incident) : undefined,
    standoutCount: standouts.length,
    standouts: standouts.slice(0, opts.maxRows ?? standouts.length),
  };
}

export function siteDigest(input: SiteDigestInput, now = Date.now()) {
  const cloudflareDelay = delayFacts(input.delay, now, {
    about: 'how long a Cloudflare configuration change takes to reach every probe location',
    propagation: PROPAGATION_DELAY_JOBS, fleet: true,
  });
  // Only what differs from normal reaches the model: routine reroutes keep their count but lose
  // their names, and the last-24-hours view (a different baseline) is left out.
  const routing = !input.routing ? undefined : {
    status: routingStatus(input.routing),
    dataThrough: input.routing.dataThrough,
    notes: { abroad: input.routing.notes.abroad, usual: input.routing.notes.rightNowUsual },
    rightNow: {
      minutes: input.routing.rightNow.minutes,
      plans: input.routing.rightNow.plans.map(({ abroadAsUsual: _names, ...plan }) => plan),
    },
  };

  return {
    generated: utc(now),
    overall: { status: worst(cloudflareDelay?.status, routing?.status) },
    cloudflareDelay,
    routing,
    secondary: {
      bunnyDelay: delayFacts(input.bunny, now, { about: 'how long a Bunny CDN configuration change takes to reach every probe location', maxRows: SECONDARY_ROWS }),
      googleDelay: delayFacts(input.google, now, { about: 'how long a Google Cloud configuration change takes to reach every probe location', maxRows: SECONDARY_ROWS }),
      workersAi: secondary(input.ai),
      // Cloudflare's own products only; the six routing plans are covered above.
      cloudflarePerformance: secondary(input.perf, (name) => name.startsWith('cloudflare-')),
    },
  };
}

export type SiteDigestFacts = ReturnType<typeof siteDigest>;

/** The areas the summary has a line for, in the order the page lists them. */
export const DIGEST_AREAS = [
  { key: 'cloudflareDelay', label: 'Cloudflare delay', href: '/delay' },
  { key: 'routing', label: 'Routing', href: '/routing?live' },
  { key: 'bunnyDelay', label: 'Bunny delay', href: null },
  { key: 'googleDelay', label: 'Google Cloud delay', href: null },
  { key: 'workersAi', label: 'Workers AI', href: '/ai' },
  { key: 'cloudflarePerformance', label: 'Cloudflare performance', href: '/perf' },
] as const;

/** Splits the model's "Label: sentence" lines by area; anything unlabelled is dropped. */
export function digestLines(text: string): Record<string, string> {
  const labels = new Map<string, string>([['overall', 'overall'], ...DIGEST_AREAS.map((a) => [a.label.toLowerCase(), a.key] as [string, string])]);
  const out: Record<string, string> = {};
  for (const line of text.split(/\n+/)) {
    const m = /^\s*([A-Za-z ]+?)\s*:\s*(.+)$/.exec(line);
    const key = m && labels.get(m[1].toLowerCase());
    if (key && !out[key]) out[key] = m![2].trim();
  }
  return out;
}
