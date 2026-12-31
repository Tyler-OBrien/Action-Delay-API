// Logic checks for /digest (src/lib/siteDigest.ts): which jobs stand out, how figures are
// formatted for quoting, and that the secondary sections stay short. Run with `pnpm test:digest`.
import assert from 'node:assert/strict';
import { digestLines, duration, routingStatus, siteDigest } from '../src/lib/siteDigest.ts';
import { unverifiedNumbers } from '../src/lib/routingDigest.ts';

const now = Date.parse('2026-12-17T18:30:00Z');

// Durations read the way a person would quote them.
{
  assert.equal(duration(532), '532 ms');
  assert.equal(duration(999.6), '1000 ms');
  assert.equal(duration(1191.5), '1.2 s');
  assert.equal(duration(59964), '60 s');
  assert.equal(duration(1505084.5), '25.1 min');
  assert.equal(duration(3 * 3600e3 + 12 * 60e3), '3.2 h');
  assert.equal(duration(null), undefined);
  assert.equal(duration(NaN), undefined);
}

const job = (median, baseline, extra = {}) => ({ median, p90: median * 1.5, p99: median * 3, baseline, trendPercent: 0, errors24h: 0, spark: [], ...extra });
const overview = (jobs) => ({ kind: 'delay', generatedAt: '', fleet: { median: 2377, p90: 4684.6, trendPercent: 2.5, spark: [] }, jobs, hourOfDay: [], partial: false, warnings: [] });
const run = (internalJobName, jobName, extra = {}) => ({ internalJobName, jobName, lastRunStatus: 'Deployed', lastRunLengthMs: 100, currentRunStatus: 'Deployed', currentRunLengthMs: 100, ...extra });

// Delay: only jobs with something to say are listed, right-now problems first.
{
  const facts = siteDigest({
    routing: null,
    delay: {
      overview: overview({
        worker: job(1191.5, 811),
        edge: job(6000, 4000),
        dns: job(3706, 3713),
        purge: job(401, 398, { errors24h: 1 }),
        waf: job(2204, 1854.3),
        pagerule: job(5678, 5181, { errors24h: 12 }),
        logpush: job(38274, 39913.5),
        cron: job(59964, 59971.5),
        cert: job(1505084.5, 1433554.5),
        ghost: job(100, 10),
        tiny: job(12, 6),
      }),
      jobs: [
        run('worker', 'Worker Script Delay Job'), run('edge', 'Edge Rule Delay Job'), run('dns', 'DNS Delay Job'), run('purge', 'Purge Job'), run('waf', 'WAF Job'), run('pagerule', 'Page Rule Job'),
        run('logpush', 'Logpush Job', { currentRunStatus: 'Deployed', currentRunLengthMs: 240000 }),
        run('cron', 'Cron Job', { currentRunStatus: 'API_Error' }),
        run('cert', 'Certificate Job', { currentRunStatus: 'Pending', currentRunLengthMs: 10000000 }),
        run('tiny', 'Tiny Job', { currentRunLengthMs: 12 }),
      ],
      incidents: [
        { target: 'worker', startedAt: '2026-12-17T18:00:00Z', endedAt: null, active: true, currentValue: '9s', thresholdValue: '5s' },
        { target: 'dns', startedAt: '2026-12-17T02:00:00Z', endedAt: '2026-12-17T03:00:00Z', active: false },
        { target: 'old', startedAt: '2026-12-01T02:00:00Z', endedAt: '2026-12-01T03:00:00Z', active: false },
      ],
    },
    ai: null,
    perf: null,
  }, now);
  const d = facts.cloudflareDelay;
  assert.equal(d.status, 'Potential issues', 'an active incident');
  assert.equal(d.standoutCount, 5);
  assert.equal(facts.overall.status, 'Potential issues');
  assert.equal(d.fleetTypical, '2.4 s');
  assert.equal(d.jobsMeasured, 11);
  assert.deepEqual(d.activeIncidents, [{ target: 'worker', started: '18:00 UTC', ended: undefined, value: '9s', threshold: '5s' }]);
  assert.deepEqual(d.incidentsEndedInLast24Hours.map((i) => i.target), ['dns'], 'older incidents are left out');
  // worker: +47% but 1.2 s is under the floor. dns: steady. purge: one error is routine. waf: +19% is under the bar. ghost: no such job. tiny: 6 ms is under the bar.
  assert.deepEqual(d.standouts.map((s) => s.job), ['Logpush Job', 'Cron Job', 'Certificate Job', 'Page Rule Job', 'Edge Rule Delay Job'], 'right-now problems first');
  const by = Object.fromEntries(d.standouts.map((s) => [s.job, s]));
  assert.deepEqual(by['Edge Rule Delay Job'], {
    job: 'Edge Rule Delay Job', measures: 'other (not counted in the fleet numbers)', typicalLast24Hours: '6 s', usualPrevious6Days: '4 s',
    changePercent: 50, p90Last24Hours: '9 s', apiErrorsIn24Hours: undefined, latestRun: undefined, runInProgress: undefined,
  });
  assert.equal(by['Cron Job'].latestRun, 'failed (API_Error)');
  assert.equal(by['Cron Job'].measures, 'other (not counted in the fleet numbers)');
  assert.equal(by['Logpush Job'].latestRun, 'slow: took 4 min');
  assert.equal(by['Certificate Job'].runInProgress, 'already at 2.8 h');
  assert.equal(by['Certificate Job'].latestRun, undefined, 'the finished run before it was fine');
  assert.equal(by['Page Rule Job'].apiErrorsIn24Hours, 12);
  assert.equal(by['Page Rule Job'].changePercent, undefined);
  assert.deepEqual(unverifiedNumbers('Edge Rule is at 6 s, up 50% from 4 s; Logpush took 4 min.', facts), []);
  assert.deepEqual(unverifiedNumbers('Edge Rule is at 6000 ms, up 51%.', facts), ['6000', '51']);
}

// Secondary sections: counts stay complete, lists stop at three, Cloudflare's own perf jobs only.
{
  const ai = overview({
    a: job(1300, 1000), b: job(2000, 1000), c: job(1500, 1000), d: job(1250, 1000), e: job(1100, 1000),
    f: job(500, 500, { errors24h: 116 }), g: job(500, 500, { errors24h: 9 }), h: job(900, 1000, { errors24h: 53 }), i: job(600, 1000),
  });
  const perf = overview({ 'cloudflare-r2-upload': job(481, 179), 'aws-s3-upload': job(900, 100), 'cloudflare-kv': job(8, 8) });
  const facts = siteDigest({ routing: null, delay: { overview: null, jobs: [], incidents: null }, ai, perf }, now);
  assert.equal(facts.cloudflareDelay, undefined, 'missing delay data is left out, not invented');
  assert.equal(facts.overall.status, 'Healthy', 'the secondary areas never move the overall status');
  assert.equal(facts.secondary.workersAi.status, 'Mostly healthy');
  assert.equal(facts.routing, undefined);
  const w = facts.secondary.workersAi;
  assert.equal(w.measured, 9);
  assert.equal(w.slowerThanUsualCount, 4);
  assert.deepEqual(w.slowerThanUsual, [
    { name: 'b', typical: '2 s', usual: '1 s', changePercent: 100 },
    { name: 'c', typical: '1.5 s', usual: '1 s', changePercent: 50 },
    { name: 'a', typical: '1.3 s', usual: '1 s', changePercent: 30 },
  ]);
  assert.equal(w.withErrorsCount, 2);
  assert.deepEqual(w.mostErrors, [{ name: 'f', errorsIn24Hours: 116 }, { name: 'h', errorsIn24Hours: 53 }]);
  const p = facts.secondary.cloudflarePerformance;
  assert.equal(p.measured, 2, 'other providers are left out');
  assert.deepEqual(p.slowerThanUsual, [{ name: 'cloudflare-r2-upload', typical: '481 ms', usual: '179 ms', changePercent: 169 }]);

  const none = siteDigest({ routing: null, delay: { overview: null, jobs: [], incidents: null }, ai: null, perf: null }, now);
  assert.deepEqual(none.secondary, { bunnyDelay: undefined, googleDelay: undefined, workersAi: undefined, cloudflarePerformance: undefined });
}

// Categories: computed, worst wins, and only delay and routing set the overall one.
{
  const delayWith = (jobs, runs, incidents = []) => siteDigest({ routing: null, delay: { overview: overview(jobs), jobs: runs, incidents }, ai: null, perf: null }, now);
  const steady = { dns: job(3706, 3713) }, dnsRun = [run('dns', 'DNS Delay Job', { currentRunLengthMs: 3700 })];
  assert.equal(delayWith(steady, dnsRun).cloudflareDelay.status, 'Healthy');
  assert.equal(delayWith({ worker: job(1191.5, 811) }, [run('worker', 'Worker')]).cloudflareDelay.status, 'Healthy', '+47% but still about a second');
  assert.equal(delayWith({ worker: job(2900, 811) }, [run('worker', 'Worker')]).cloudflareDelay.status, 'Healthy', 'under the floor whatever the percentage');
  assert.equal(delayWith({ worker: job(3100, 811) }, [run('worker', 'Worker')]).cloudflareDelay.status, 'Mostly healthy', 'slower than usual and past the floor');
  assert.equal(delayWith({ waf: job(8000, 4000) }, [run('waf', 'WAF')]).cloudflareDelay.status, 'Mostly healthy', 'slower than usual');
  assert.equal(delayWith({ waf: job(4000, 8000) }, [run('waf', 'WAF')]).cloudflareDelay.status, 'Healthy', 'faster than usual is not a problem');
  // A slow run: twice the p99 and past the floor. One of them is worth a mention, not an alarm.
  assert.equal(delayWith({ purge: job(400, 400) }, [run('purge', 'Purge', { currentRunLengthMs: 2900 })]).cloudflareDelay.status, 'Healthy', '7x typical but under 3 s');
  assert.equal(delayWith(steady, [run('dns', 'DNS Delay Job', { currentRunLengthMs: 20000 })]).cloudflareDelay.status, 'Healthy', 'under twice the p99');
  assert.equal(delayWith(steady, [run('dns', 'DNS Delay Job', { currentRunLengthMs: 23000 })]).cloudflareDelay.status, 'Mostly healthy', 'one slow run');
  assert.equal(delayWith(steady, [run('dns', 'DNS Delay Job', { currentRunStatus: 'Pending', currentRunLengthMs: 23000, lastRunLengthMs: 3700 })]).cloudflareDelay.status, 'Mostly healthy', 'a run stuck in progress');
  assert.equal(delayWith(steady, dnsRun, [{ target: 'dns', startedAt: '2026-12-17T02:00:00Z', endedAt: '2026-12-17T03:00:00Z', active: false }]).cloudflareDelay.status, 'Mostly healthy', 'an incident earlier today');
  assert.equal(delayWith(steady, [run('dns', 'DNS Delay Job', { currentRunStatus: 'Errored' })]).cloudflareDelay.status, 'Potential issues', 'a failed latest run');

  const region = (verdict = 'normal') => ({ locations: 18, percentAbroad: 0, usualPercentAbroad: 0, verdict });
  const routing = (plan) => ({
    dataThrough: '18:30 UTC', notes: { abroad: 'another continent', rightNowUsual: 'same hours, previous 7 days', last24HoursUsual: 'x' },
    rightNow: { minutes: 5, plans: [{ plan: 'Free', regions: { northAmerica: region(), europe: region(), elsewhere: region() }, unusualCount: 0, unusual: [], abroadAsUsualCount: 1, abroadAsUsual: ['Lagos (LOS) to London (LHR)'], probesFailing: [], ...plan }] },
    last24Hours: { plans: [{ plan: 'Free', percentAbroad: 5, unusual: [{ location: 'Lagos (LOS)', percentAbroad: 74, usualPercentAbroad: 65 }] }] },
  });
  assert.equal(routingStatus(routing({})), 'Healthy');
  assert.equal(routingStatus(routing({ unusualCount: 1 })), 'Mostly healthy');
  assert.equal(routingStatus(routing({ probesFailing: [{ location: 'DEN', percentOfProbes: 40 }] })), 'Mostly healthy');
  assert.equal(routingStatus(routing({ regions: { northAmerica: region('elevated'), europe: region(), elsewhere: region() } })), 'Potential issues');

  const both = siteDigest({ routing: routing({ unusualCount: 1 }), delay: { overview: overview(steady), jobs: dnsRun, incidents: [] }, ai: null, perf: null }, now);
  assert.equal(both.cloudflareDelay.status, 'Healthy');
  assert.equal(both.routing.status, 'Mostly healthy');
  assert.equal(both.overall.status, 'Mostly healthy', 'the worse of delay and routing');

  // Routing reaches the model with only what differs from normal: routine reroutes keep their
  // count but not their names, and the last-24-hours view is left out.
  assert.equal(both.routing.last24Hours, undefined);
  assert.equal(both.routing.rightNow.plans[0].abroadAsUsual, undefined);
  assert.equal(both.routing.rightNow.plans[0].abroadAsUsualCount, 1);
  assert(!JSON.stringify(both.routing).includes('Lagos'), 'no routine location is named');

  // Other providers' delay jobs: same rules, no pooled fleet figure, never the overall status.
  const others = siteDigest({
    routing: null, delay: { overview: overview(steady), jobs: dnsRun, incidents: [] }, ai: null, perf: null,
    bunny: { overview: overview({ bunnydns: job(5540, 5539), bunnypurge: job(9000, 4500) }), jobs: [run('bunnydns', 'Bunny DNS Delay Job', { currentRunLengthMs: 5500 }), run('bunnypurge', 'Bunny Purge Job', { currentRunLengthMs: 9000 })], incidents: [] },
    google: { overview: overview({ googledns: job(474, 476) }), jobs: [run('googledns', 'Google Cloud DNS Delay Job', { currentRunStatus: 'Errored' })], incidents: null },
  }, now);
  const b = others.secondary.bunnyDelay;
  assert.equal(b.status, 'Mostly healthy');
  assert.equal(b.jobsMeasured, 2);
  assert.equal(b.fleetTypical, undefined, 'unlike jobs are not pooled');
  assert.deepEqual(b.standouts.map((x) => [x.job, x.changePercent, x.measures]), [['Bunny Purge Job', 100, undefined]]);
  assert.equal(others.secondary.googleDelay.status, 'Potential issues', 'a failed latest run');
  assert.equal(others.secondary.googleDelay.activeIncidents, undefined, 'incidents unavailable');
  assert.equal(others.overall.status, 'Healthy', 'other providers never move the overall status');
}

// The model's lines are split by label; anything else is ignored.
{
  assert.deepEqual(digestLines('Overall: Mostly fine.\n\ncloudflare delay: Worker Script is up 47%.\nRouting:  Jakarta is abroad: 100%.\nNote: ignore me\nstray text\nWorkers AI: 4 models have errors.\nRouting: again'), {
    overall: 'Mostly fine.', cloudflareDelay: 'Worker Script is up 47%.', routing: 'Jakarta is abroad: 100%.', workersAi: '4 models have errors.',
  });
  assert.deepEqual(digestLines('Bunny delay: fine.\nGoogle Cloud delay: LB is slow.'), { bunnyDelay: 'fine.', googleDelay: 'LB is slow.' });
  assert.deepEqual(digestLines(''), {});
}

// The route: without a summary the answer is kept for a minute, with a fixed text instead of the model's error.
{
  const kept = new Map();
  globalThis.caches = {
    default: {
      match: async (key) => (new URL(key.url).pathname === '/api/overview/delay' ? Response.json(overview({ worker: job(1191.5, 811) })) : kept.get(key.url)?.clone()),
      put: async (key, response) => void kept.set(key.url, response),
    },
  };
  globalThis.fetch = async () => Response.json({ data: [] });
  Date.now = () => now;
  console.error = () => {};
  const { env } = await import('../src/lib/bunnyEnv.ts');
  const { GET } = await import('../src/pages/api/digest.ts');
  for (const [name, model, error, seconds] of [
    ['fails', async () => { throw new Error('5007: secret detail'); }, "the model didn't answer", 60],
    ['says nothing', async () => ({ response: ' ' }), 'no summary was produced', 60],
    ['answers', async () => ({ response: 'Overall: Fine.' }), null, 300],
  ]) {
    kept.clear();
    let runs = 0;
    env.AI = { run: () => { runs += 1; return model(); } };
    const [first, second] = [await GET({ request: new Request('https://site.test/api/digest') }), await GET({ request: new Request('https://site.test/api/digest') })];
    assert.equal(runs, 1, `${name}: the second visit gets the kept answer`);
    assert.equal(second.headers.get('cache-control'), `public, max-age=60, s-maxage=${seconds}`, name);
    assert.equal((await first.json()).error, error, name);
  }
}

console.log('digest logic: ok');
