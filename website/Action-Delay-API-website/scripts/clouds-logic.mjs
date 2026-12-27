import assert from 'node:assert/strict';
import { CLOUDS, cloudChecks, cloudProblems, partNames } from '../src/lib/clouds.ts';
import { EXPERIMENTS } from '../src/lib/compare/experiments.ts';

const row = (jobName, outcome, count) => ({ jobName, outcome, count });
const check = (recent, longer, provider, name) => cloudChecks(recent, longer).find((c) => c.provider === provider).checks.find((s) => s.name === name);

// 80% is enough, below is not, and our own probes' problems don't count.
assert.equal(check([row('aws-lambda-uncached-hello-world', 'deployed', 80), row('aws-lambda-uncached-hello-world', 'upstream_timeout', 20)], [], 'AWS', 'Lambda').working, true);
assert.equal(check([row('aws-lambda-uncached-hello-world', 'deployed', 79), row('aws-lambda-uncached-hello-world', 'upstream_status', 21)], [], 'AWS', 'Lambda').working, false);
assert.equal(check([row('aws-lambda-uncached-hello-world', 'deployed', 1), row('aws-lambda-uncached-hello-world', 'probe_failed', 99)], [], 'AWS', 'Lambda').working, true);
// Nothing measured is not an outage.
assert.equal(check([], [], 'AWS', 'S3').working, null);
assert.equal(check([row('aws-storage-enam-upload-10kb', 'transport_failed', 9)], [], 'AWS', 'S3').working, null);
// A test that runs every 20 minutes uses the longer window, the others never do.
assert.equal(check([], [row('vercel-cached-static', 'deployed', 66)], 'Vercel', 'CDN').working, true);
assert.equal(check([row('aws-storage-enam-upload-10kb', 'upstream_timeout', 9)], [row('aws-storage-enam-upload-10kb', 'deployed', 900)], 'AWS', 'S3').working, false);
// The response time is the linked test's own, and the last check any of the service's tests.
const s3 = cloudChecks([{ ...row('aws-storage-enam-download-10kb', 'deployed', 60), medianResponseLatency: 40 }, { ...row('aws-storage-enam-upload-10kb', 'deployed', 60), medianResponseLatency: 55 }], [], new Map([
  ['aws-storage-enam-download-10kb', '2026-12-27T03:00:01Z'], ['aws-storage-enam-upload-10kb', '2026-12-27T03:00:44Z'], ['aws-lambda-uncached-hello-world', '2026-12-27T03:05:00Z'],
])).find((c) => c.provider === 'AWS').checks.find((s) => s.name === 'S3');
assert.equal(s3.latency, 40);
assert.equal(s3.checkedAt, '2026-12-27T03:00:44Z');
// Bad steps in a row are one problem, a good one ends it, and one without results doesn't.
const at = (minute, outcome, jobName = 'aws-storage-enam-upload-10kb') => ({ time: `2026-12-27T03:${minute}:00Z`, ...row(jobName, outcome, 60) });
assert.deepEqual(cloudProblems([at('50', 'upstream_status'), at('00', 'upstream_timeout'), at('10', 'upstream_timeout'), at('20', 'probe_failed'), at('30', 'upstream_timeout'), at('40', 'deployed'), at('00', 'deployed', 'aws-lambda-uncached-hello-world')]), [
  { service: 'AWS S3', parts: [], from: '2026-12-27T03:50:00.000Z', to: '2026-12-27T04:00:00.000Z' },
  { service: 'AWS S3', parts: [], from: '2026-12-27T03:00:00.000Z', to: '2026-12-27T03:40:00.000Z' },
]);
// Every test counts on its own: one region that fails isn't hidden by the others, and is named.
const r2 = [row('cloudflare-r2-wnam-upload-10kb', 'upstream_timeout', 60), row('cloudflare-r2-enam-download-10kb', 'deployed', 60), row('cloudflare-r2-uncached-10kb', 'deployed', 4000)];
const west = check(r2, [], 'Cloudflare', 'R2');
assert.deepEqual([west.working, west.failing, west.worked, west.asked], [false, ['US West'], 0, 60]);
// When everything fails there is no part to name.
assert.deepEqual(check(r2.map((r) => ({ ...r, outcome: 'upstream_status' })), [], 'Cloudflare', 'R2').failing, []);
// The time of a service with several regions is the middle one.
assert.equal(check(['enam', 'wnam', 'weur', 'eeur', 'apac', 'oc'].map((region, i) => ({ ...row(`cloudflare-r2-${region}-download-10kb`, 'deployed', 60), medianResponseLatency: 50 + i * 10 })), [], 'Cloudflare', 'R2').latency, 70);
// Name servers have a line of their own.
assert.equal(check([row('dns:dns', 'deployed', 660), row('dns:dnsfree', 'upstream_timeout', 660)], [], 'Cloudflare', 'DNS').failing[0], 'Free plan');
assert.equal(check([row('dns:awsdns', 'upstream_timeout', 66)], [], 'AWS', 'Route 53').working, false);
// A problem lasts until the failing test works again, also when others of the service work in between.
const kv = (minute, outcome) => at(minute, outcome, 'cloudflare-kv-upload-10kb'), reads = (minute) => at(minute, 'deployed', 'cloudflare-kv-cached-10kb');
assert.deepEqual(cloudProblems([kv('00', 'upstream_timeout'), reads('00'), reads('10'), kv('20', 'upstream_timeout'), reads('20'), kv('40', 'deployed'), reads('40')]), [
  { service: 'Cloudflare KV', parts: ['writes'], from: '2026-12-27T03:00:00.000Z', to: '2026-12-27T03:30:00.000Z' },
]);
assert.equal(partNames(['US West', 'Asia', 'Oceania', 'US East']), 'US West, Asia and 2 more');
assert.equal(partNames(['US West', 'Asia']), 'US West and Asia');
// Every check counts the test it shows, and performance tests are ones we know.
for (const { provider, services } of CLOUDS) for (const s of services) {
  assert.ok(s.page.includes(':') || EXPERIMENTS.has(s.page), `${provider} ${s.name}: ${s.page}`);
  assert.ok(s.tests.some((t) => s.page.startsWith(t)), `${provider} ${s.name} doesn't count ${s.page}`);
}
console.log('clouds: checks passed');
