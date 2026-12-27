import assert from 'node:assert/strict';
import { CLOUDS, cloudChecks, cloudProblems } from '../src/lib/clouds.ts';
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
  { service: 'AWS S3', from: '2026-12-27T03:50:00.000Z', to: '2026-12-27T04:00:00.000Z' },
  { service: 'AWS S3', from: '2026-12-27T03:00:00.000Z', to: '2026-12-27T03:40:00.000Z' },
]);
// Every check links to a test we know, and counts it.
for (const { provider, services } of CLOUDS) for (const s of services) {
  assert.ok(EXPERIMENTS.has(s.page), `${provider} ${s.name}: ${s.page}`);
  assert.ok(s.tests.some((t) => s.page.startsWith(t)), `${provider} ${s.name} doesn't count ${s.page}`);
}
console.log('clouds: checks passed');
