import assert from 'node:assert/strict';
import { overviewSpecs, buildOverview } from '../src/lib/compare/overview.ts';
import { buildQuery } from '../src/lib/compare/gql.ts';
import { validateSpec } from '../src/lib/compare/spec.ts';
import { LIMITS } from '../src/lib/compare/catalog.ts';

const now = Date.parse('2026-09-22T12:00:00Z');
const H = 3_600_000;

// Every spec validates, fits the endpoint's root-field budget, and names the
// p90/p99 fields adp-proxy generates.
for (const kind of ['delay', 'ai']) {
  const ctx = { jobs: kind === 'delay' ? ['worker', 'dns'] : null };
  const specs = overviewSpecs(kind, ctx, now);
  for (const [name, spec] of Object.entries(specs)) {
    if (!spec) continue;
    const v = validateSpec(spec, now);
    assert.equal(v.ok, true, `${kind}.${name}: ${v.errors}`);
    assert(spec.series.length <= LIMITS.maxRootFields, `${kind}.${name} exceeds root fields`);
  }
  assert.deepEqual(Object.keys(specs), ['day', 'week', 'hourly'], 'no regional queries');
  assert.equal(specs.hourly.series.length, 1, 'hourly is one fleet series');
  const q = buildQuery(specs.day).query;
  const metric = kind === 'delay' ? 'RunLength' : 'AverageResponseLatency';
  for (const op of ['median', 'p90', 'p99']) assert(q.includes(`${op}${metric}`), `${kind} day query selects ${op}${metric}`);
  if (kind === 'delay') {
    assert.deepEqual(specs.day.series[0].filters.jobName, ['worker', 'dns']);
  } else {
    assert.equal(specs.day.series[0].filters, undefined, 'AI reads every model active in the window');
  }
}

// Per-job rows cover every listed job; the fleet numbers pool only the
// propagation jobs, so cron cadence or logpush lag never joins that median.
{
  const { PROPAGATION_DELAY_JOBS } = await import('../src/data/jobCategories.ts');
  for (const n of ['cron', 'cert', 'queue', 'logpush', 'workerlogs', 'analytics', 'workeranalytics']) assert(!PROPAGATION_DELAY_JOBS.has(n), `${n} is not a propagation job`);
  for (const n of ['worker', 'wfp', 'dns', 'dnsfree', 'waf', 'pagerule', 'purge', 'customhostnames']) assert(PROPAGATION_DELAY_JOBS.has(n), `${n} is a propagation job`);
  const specs = overviewSpecs('delay', { jobs: ['worker', 'cron', 'logpush'], aggregateJobs: ['worker'] }, now);
  assert.deepEqual(specs.day.series[0].filters.jobName, ['worker', 'cron', 'logpush'], 'per-job rows keep every job');
  assert.deepEqual(specs.day.series[4].filters.jobName, ['worker'], 'fleet median pools propagation only');
  assert.deepEqual(specs.day.series[5].filters.jobName, ['worker'], 'fleet p90 pools propagation only');
  assert.deepEqual(specs.week.series[1].filters.jobName, ['worker'], 'fleet trend pools propagation only');
  assert.deepEqual(specs.hourly.series[0].filters.jobName, ['worker'], 'time of day pools propagation only');
}

// Reduction over fixture rows: medians of buckets, summed errors, trend of the
// last day against the six before it.
const fields = {
  s0: 'medianRunLength', s1: 'p90RunLength', s2: 'p99RunLength', s3: 'countErrors', s4: 'medianRunLength', s5: 'p90RunLength',
};
const bucketTimes = (hours, step, count) => Array.from({ length: count }, (_, i) => new Date(now - hours * H + (i + 1) * step * H).toISOString());
const fakeFetch = async (_url, init) => {
  const { query, variables } = JSON.parse(init.body);
  const isWeek = Date.parse(variables.from) < now - 2 * 24 * H;
  // The hourly spec is the only 7-day query with a single ungrouped series.
  if (isWeek && !query.includes('s1:')) {
    const pts = bucketTimes(168, 1, 167).map((time) => ({ time, medianRunLength: 1000 + 100 * new Date(time).getUTCHours() }));
    return new Response(JSON.stringify({ data: { s0: { tier: 'raw', intervalMinutes: 60, points: pts } } }));
  }
  const data = {};
  for (const [, alias, family] of query.matchAll(/(s\d+): (\w+)\(/g)) {
    const grouped = /points \{ time jobName/.test(query.split(`${alias}:`)[1].split('\n')[0]);
    if (isWeek) {
      // 6-hour buckets: a slow ramp from 1000 for six days, then 5000 on the
      // last day. The ramp makes the prior-only median (1110, after the partial first bucket is dropped) differ from the
      // all-buckets median, so a baseline that leaks the last day fails.
      const pts = bucketTimes(168, 6, 26).map((time, i) => ({ time, v: Date.parse(time) >= now - 24 * H ? 5000 : 1000 + 10 * i }));
      data[alias] = { tier: 'm30', intervalMinutes: 360, points: grouped
        ? pts.flatMap((p) => [{ time: p.time, jobName: 'worker', medianRunLength: p.v }, { time: p.time, jobName: 'dns', medianRunLength: p.v / 2 }])
        : pts.map((p) => ({ time: p.time, medianRunLength: p.v })) };
      continue;
    }
    const field = fields[alias];
    const value = { s0: 500, s1: 900, s2: 1500, s3: 2, s4: 600, s5: 1000 }[alias];
    const pts = bucketTimes(24, 0.5, 46);
    data[alias] = { tier: 'raw', intervalMinutes: 30, points: grouped
      ? pts.map((time) => ({ time, jobName: 'worker', [field]: value }))
      : pts.map((time) => ({ time, [field]: value })) };
    assert(family);
  }
  return new Response(JSON.stringify({ data }));
};

const realNow = Date.now;
Date.now = () => now; // validateSpec clamps `to` against the clock
try {
  const out = await buildOverview('delay', { jobs: ['worker', 'dns'] }, 'mock', fakeFetch, now);
  assert.equal(out.partial, false);
  assert.equal(out.jobs.worker.median, 500);
  assert.equal(out.jobs.worker.p90, 900);
  assert.equal(out.jobs.worker.p99, 1500);
  assert.equal(out.jobs.worker.errors24h, 2 * 46);
  assert.equal(out.jobs.worker.baseline, 1110);
  assert.equal(out.jobs.worker.trendPercent, 350.5);
  assert.equal(out.jobs.dns.median, null, 'no day data for dns');
  assert.equal(out.jobs.dns.baseline, 555);
  assert.equal(out.jobs.dns.trendPercent, 350.5);
  assert(out.jobs.worker.spark.length >= 20);
  assert.equal(out.fleet.median, 600);
  assert.equal(out.fleet.p90, 1000);
  assert.equal(out.fleet.trendPercent, 350.5);
  assert.equal('regions' in out, false, 'no regional section');
  assert.equal(out.hourOfDay.length, 24);
  assert.equal(out.hourOfDay[3], 1300, 'hour of day is keyed by UTC hour');
  assert.equal(out.hourOfDay[17], 2700);

  // A failed hourly query hides only the strip.
  const noHourly = async (url, init) => {
    const { query, variables } = JSON.parse(init.body);
    return Date.parse(variables.from) < now - 2 * 24 * H && !query.includes('s1:') ? new Response('nope', { status: 500 }) : fakeFetch(url, init);
  };
  const withoutStrip = await buildOverview('delay', { jobs: ['worker'] }, 'mock', noHourly, now);
  assert.equal(withoutStrip.partial, true);
  assert.equal(withoutStrip.jobs.worker.median, 500);
  assert(withoutStrip.hourOfDay.every((v) => v === null));

  // A failed weekly query degrades to a partial answer, not a failure.
  const isWeekly = (init) => { const b = JSON.parse(init.body); return Date.parse(b.variables.from) < now - 2 * 24 * H && b.query.includes('s1:'); };
  const flaky = async (url, init) => (isWeekly(init) ? new Response('nope', { status: 500 }) : fakeFetch(url, init));
  const partial = await buildOverview('delay', { jobs: ['worker'] }, 'mock', flaky, now);
  assert.equal(partial.partial, true);
  assert.equal(partial.jobs.worker.median, 500);
  assert.equal(partial.jobs.worker.trendPercent, null);

  // Both core queries failing is an error the route turns into a 502.
  await assert.rejects(buildOverview('delay', { jobs: ['worker'] }, 'mock', async () => new Response('x', { status: 500 }), now));
} finally {
  Date.now = realNow;
}

console.log('Overview specs, reduction, trend, time of day and partial-failure checks passed.');
