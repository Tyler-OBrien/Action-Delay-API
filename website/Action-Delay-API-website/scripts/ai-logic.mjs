import assert from 'node:assert/strict';
import { AI_TASK_ORDER, AI_TASKS, aiTask, readAiModels, shareText } from '../src/lib/aiModels.ts';
import { startOf } from '../src/lib/run.ts';

const HALF_HOUR = 30 * 60_000, NOW = Date.parse('2026-12-29T06:10:00Z');
const at = (halfHoursAgo) => new Date(Math.floor(NOW / HALF_HOUR) * HALF_HOUR - halfHoursAgo * HALF_HOUR).toISOString();
const probe = (ago, median, more = {}) => ({ time: at(ago), jobName: '@cf/a/B', outcome: 'deployed', count: 90, medianResponseLatency: median, p90ResponseLatency: median * 1.5, ...more });
const failed = (ago, count, outcome = 'upstream_timeout') => probe(ago, 30_000, { count, outcome });
const week = Array.from({ length: 84 }, (_, i) => probe(i * 4, 1000));
const read = (day, weekly = week) => readAiModels(day, weekly, NOW)['@cf/a/b'];

// Names come out in lower case; a day is 48 half hours, the newest last.
const calm = read([probe(0, 1000), probe(1, 1100), probe(47, 1000), probe(60, 9000)]);
assert.equal(calm.usual, 1000);
assert.equal(calm.day.length, 48);
assert.deepEqual(calm.day.map((s) => s.state).filter(Boolean), ['good', 'good', 'good']);
assert.equal(calm.day[47].median, 1000);
assert.deepEqual([calm.now.state, calm.now.median, calm.now.requests], ['good', 1050, 180]);

// Slow: past what nine in ten usually need (1500 ms), and at least half a second over the usual time.
assert.equal(read([probe(0, 1490)]).now.state, 'good');
assert.equal(read([probe(0, 1510)]).now.state, 'slow');
const quick = Array.from({ length: 84 }, (_, i) => probe(i * 4, 100));
assert.equal(read([probe(0, 550)], quick).now.state, 'good');
assert.equal(read([probe(0, 600)], quick).now.state, 'slow');

// Failing: 5% or more, whatever the speed. A failed request's own time never counts as an answer's.
assert.equal(read([probe(0, 1000, { count: 96 }), failed(0, 4)]).now.state, 'good');
const failing = read([probe(0, 1000, { count: 95 }), failed(0, 3), failed(0, 2, 'upstream_status')]);
assert.deepEqual([failing.now.state, failing.now.median, failing.timeouts, failing.errors, failing.requests], ['failing', 1000, 3, 2, 100]);
assert.equal(read([probe(0, 1000, { count: 4 }), failed(0, 2)]).now.state, 'good');
const silent = read([failed(0, 90)]);
assert.deepEqual([silent.now.state, silent.now.median], ['failing', null]);
// Nothing asked is not a failure.
assert.deepEqual([read([]).now.state, read([]).requests], [null, 0]);
assert.deepEqual(read([], [...week, failed(2, 90)]).week.filter((s) => s.failing).length, 1);

assert.equal(shareText(0, 10), '0%');
assert.equal(shareText(1, 10_000), '<0.1%');
assert.equal(shareText(28, 1000), '2.8%');

// Every group is shown somewhere.
assert.deepEqual([...AI_TASK_ORDER].sort(), AI_TASKS.map((t) => t.name).sort());
assert.equal(aiTask('Streams a reply to a ~20-word prompt, capped at 100 tokens; latency is the full reply.').name, 'Text');
assert.equal(aiTask('Describes a 480x502 photo, capped at 100 tokens.').name, 'Images');

assert.deepEqual(['purge', 'awsdns', 'bunnypurge'].map(startOf), ['PDX', 'PDX', 'AMS']);
console.log('AI logic checks passed');
