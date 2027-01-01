import assert from 'node:assert/strict';
import { cronLate, cronRun, jobDuration } from '../src/lib/duration.ts';
import { countFailures, failureText } from '../src/lib/failures.ts';
import { HEIGHT, mapX, mapY, roundTimes, timeScale, viewOf, WIDTH } from '../src/lib/flatMap.ts';
import { percent, placesByRegion, successOf, swarm, within } from '../src/lib/places.ts';
import { jobWindow } from '../src/lib/jobInsights.ts';
import { groupOf } from '../src/lib/sameTest.ts';

// Half and nine in ten, as the headline words it.
const times = [1, 2, 3, 4, 5, 6, 7, 8, 9, 100];
assert.equal(within(times, 0.5), 5);
assert.equal(within(times, 0.9), 9);
assert.equal(within([7], 0.5), 7);

// Dots never overlap, stay on the line when they have room, and keep the order they came in.
const xs = [50, 10, 50, 50, 52, 90], ys = swarm(xs, 10);
for (let i = 0; i < xs.length; i++) for (let j = 0; j < i; j++) assert(Math.hypot(xs[i] - xs[j], ys[i] - ys[j]) >= 9.99, `${i} and ${j} overlap`);
assert.equal(ys[1], 0);
assert.equal(ys[5], 0);

// "100%" means every one.
assert.equal(percent(0.99999), '99.9%');
assert.equal(percent(1), '100%');
const place = (id, region, ok, total) => ({ id, region, ok, total });
assert.deepEqual(successOf([place('A', 'EU', 9, 10), place('B', 'NA', 10, 10)]), { ok: 19, total: 20, share: 0.95 });
assert.equal(successOf([place('A', 'EU', null, null)]), null);
assert.deepEqual(placesByRegion([place('A', 'EU'), place('B', 'NA'), place('C', 'EU'), place('D', null)]), { EU: ['A', 'C'], NA: ['B'] });

// The whole map unless every location is in one corner, and then all of them are in view.
const at = (lat, lon) => ({ lat, lon });
assert.equal(viewOf([at(40, -74), at(1, 104), at(52, 5)]).zoom, 1);
const east = [at(42, -83), at(25, -80), at(33, -84), at(40, -74)], view = viewOf(east);
assert(view.zoom > 2 && view.width < WIDTH && view.height < HEIGHT);
for (const p of east) assert(mapX(p.lon) > view.x && mapX(p.lon) < view.x + view.width && mapY(p.lat) > view.y && mapY(p.lat) < view.y + view.height);

// A scale over a narrow range still gets a few ticks.
assert(roundTimes(timeScale(430, 880), 0.1).length >= 3);
assert.deepEqual(roundTimes(timeScale(4, 140), 0.1).map((t) => t.ms), [5, 10, 20, 50, 100].filter((ms) => timeScale(4, 140).along(ms) > 0.04));

assert.equal(failureText('[Timeout] Timeout of 30000 :('), 'No answer within 30 s');
assert.equal(failureText('[AiError]: 3045: Unknown internal error'), 'AiError 3045: Unknown internal error');
assert.equal(failureText('[InferenceUpstreamError]: {"name":"AiError","httpCode":502,'), 'InferenceUpstreamError (HTTP 502)');
const failures = countFailures([
  { timePeriod: '2026-12-27T01:00:00Z', error: '[Timeout] Timeout of 15000', count: 2 },
  { timePeriod: '2026-12-27T01:00:00Z', error: 'reset', count: 1 },
  { timePeriod: '2026-12-27T02:00:00Z', error: 'reset', count: 4 },
  { timePeriod: '2026-12-27T03:00:00Z', error: 'reset', count: 0 },
]);
assert.equal(failures.total, 7);
assert.deepEqual(failures.kinds.map((k) => [k.text, k.count]), [['reset', 5], ['No answer within 15 s', 2]]);
assert.deepEqual(failures.times.map((t) => t.count), [3, 4]);

// A page shows the same test elsewhere before its own variants, and never the mixed groups.
assert.equal(groupOf('cloudflare-worker-uncached-10kb').id, 'perf-variant-compute-functions-uncached-10kb');
assert.equal(groupOf('cloudflare-kv-upload-100b')?.breakdown, 'Payload sizes');
assert.equal(groupOf('no-such-test'), undefined);
// Cron: the delay is what's over a minute since the run before.
assert.equal(jobDuration('cron', 59_187), '0 ms');
assert.equal(jobDuration('cron', 60_475), '475 ms');
assert.equal(jobDuration('worker', 61_000), '1.02 min');
assert.equal(jobDuration('cron', undefined), '—');
assert.equal(cronRun(59_187), 'On time');
assert.equal(cronRun(68_000), 'Delayed by 8.00 s');
assert.equal(cronRun(undefined), '—');
assert.equal(cronLate(52_000), 0);
// "All data" begins with the job's own data, asked once. Every other range is what it says.
{
  const asked = [], realFetch = globalThis.fetch, started = Date.UTC(2026, 11, 24);
  globalThis.fetch = async (_url, { body }) => { asked.push(JSON.parse(body).spec); return Response.json({ series: [{ points: asked.at(-1).series[0].filters.jobName[0] === 'new' ? [] : [{ x: started, y: 5 }] }] }); };
  assert.equal((await jobWindow({ preset: 'all' }, 'job', 'awsdns')).from, new Date(started).toISOString());
  await jobWindow({ preset: 'all' }, 'job', 'awsdns');
  assert.equal(asked.length, 1);
  assert(asked[0].maxPoints <= 5000 && (Date.parse(asked[0].to) - Date.parse(asked[0].from)) / asked[0].maxPoints <= 86_400_000, 'not one point a day');
  assert.equal((await jobWindow({ from: 1.7e12, to: 1.71e12 }, 'job', 'awsdns')).from, new Date(1.7e12).toISOString());
  const week = await jobWindow({ preset: '7d' }, 'job', 'awsdns');
  assert.equal(Date.parse(week.to) - Date.parse(week.from), 7 * 86_400_000);
  assert.equal(asked.length, 1);
  assert(Date.now() - Date.parse((await jobWindow({ preset: 'all' }, 'job', 'new')).from) < 2 * 86_400_000, 'a job from today gets a day');
  globalThis.fetch = realFetch;
}

console.log('Job page logic checks passed.');
