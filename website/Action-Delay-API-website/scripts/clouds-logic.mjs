import assert from 'node:assert/strict';
import { CLOUDS, cloudChecks, cloudProblems, isStuck, partNames } from '../src/lib/clouds.ts';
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
// One AI model that fails isn't Workers AI failing.
assert.equal(check([row('ai:@cf/openai/whisper', 'upstream_status', 40), row('ai:@cf/qwen/qwen3', 'deployed', 1900)], [], 'Cloudflare', 'Workers AI').working, true);
// A name server that doesn't answer and a change that isn't accepted are told apart, and jobs with similar names aren't mixed up.
const dns = [row('dns:dns', 'deployed', 660), row('dns:dnsfree', 'deployed', 660), row('change:dns', 'api_error', 10), row('change:purge', 'deployed', 10), row('change:workerlogs', 'api_error', 10)];
assert.equal(check(dns, [], 'Cloudflare', 'DNS').working, true);
assert.deepEqual(check(dns, [], 'Cloudflare', 'Config changes').failing, ['DNS']);
assert.equal(check(dns, [], 'Cloudflare', 'Logs and analytics').working, false);
// A run in progress is only a problem long after it should have finished.
const job = (internalJobName, minutes, currentRunStatus = 'Undeployed') => ({ internalJobName, currentRunStatus, currentRunLengthMs: minutes * 60_000 });
assert.deepEqual([job('dns', 4), job('dns', 6), job('dns', 6, 'Deployed'), job('azurefirewall', 11), job('azurefirewall', 16)].map(isStuck), [false, true, false, false, true]);
// A problem lasts until the failing test works again, also when others of the service work in between.
const change = (minute, job, outcome) => ({ time: `2026-12-27T03:${minute}:00Z`, ...row(`change:${job}`, outcome, 1) });
assert.deepEqual(cloudProblems([change('00', 'azurefirewall', 'insufficient_coverage'), change('10', 'azuredns', 'deployed'), change('20', 'azurefirewall', 'insufficient_coverage'), change('20', 'azuredns', 'deployed'), change('40', 'azurefirewall', 'deployed'), change('00', 'azuredns', 'deployed')]), [
  { service: 'Azure config changes', parts: ['firewall'], from: '2026-12-27T03:00:00.000Z', to: '2026-12-27T03:30:00.000Z' },
]);
assert.equal(partNames(['US West', 'Asia', 'Oceania', 'US East']), 'US West, Asia and 2 more');
assert.equal(partNames(['US West', 'Asia']), 'US West and Asia');
// Every check counts the test it shows, and performance tests are ones we know.
for (const { provider, services } of CLOUDS) for (const s of services) {
  assert.ok(s.page.includes(':') || EXPERIMENTS.has(s.page), `${provider} ${s.name}: ${s.page}`);
  assert.ok(s.tests.some((t) => s.page.startsWith(t)), `${provider} ${s.name} doesn't count ${s.page}`);
}
console.log('clouds: checks passed');
