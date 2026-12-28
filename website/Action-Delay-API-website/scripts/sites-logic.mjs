// The site switcher: which page of another site each page leads to.
import assert from 'node:assert/strict';
const { matchingPath, SAME_CHANGE, SITES } = await import('../src/data/sites.ts');

const cases = [
  ['/', 'Bunny', '/'], ['/delay/', 'Google', '/delay/'], ['/delay', 'Google', '/delay/'], ['/delay/overview/', 'Bunny', '/delay/overview/'],
  ['/job/dns/', 'Google', '/job/googledns/'], ['/job/googledns', 'Cloudflare', '/job/dns/'], ['/job/bunnyshieldrule/', 'Google', '/job/googlearmor/'],
  ['/job/purge/', 'Google', '/job/googlepurge/'], ['/job/googlelb/', 'Cloudflare', '/job/pagerule/'], ['/job/bunnyedgerule/', 'AWS', '/delay/'], ['/job/fastlypurge/', 'Bunny', '/job/bunnypurge/'], ['/job/azuredns/', 'Bunny', '/job/bunnydns/'], ['/job/googlelb/', 'Vercel', '/delay/'], ['/job/pagerule/', 'Fastly', '/job/fastlyconfig/'], ['/job/fastlydictionary/', 'Cloudflare', '/delay/'], ['/job/dns/', 'Fastly', '/delay/'], ['/job/vultrdns/', 'AWS', '/job/awsdns/'], ['/job/godaddydns/', 'Bunny', '/job/bunnydns/'],
  ['/job/worker/', 'AWS', '/job/awsfunction/'], ['/job/awswaf/', 'Bunny', '/job/bunnyshieldrule/'], ['/job/awsfunction/', 'Google', '/delay/'],
  ['/job/vercelpurge/', 'Cloudflare', '/job/purge/'], ['/job/purgetag/', 'Vercel', '/job/vercelpurge/'], ['/perf/', 'Vercel', '/perf/'], ['/job/googlepurge/', 'Azure', '/job/azurepurge/'], ['/job/azurefirewall/', 'Cloudflare', '/job/waf/'], ['/job/worker/', 'Azure', '/delay/'],
  ['/perf/googlecloud-run-uncached-hello-world/', 'Cloudflare', '/perf/'], ['/locations/AMS/', 'Bunny', '/locations/'],
  ['/ai/@cf/meta/llama/', 'Google', '/'], ['/routing/', 'Bunny', '/'], ['/404', 'Google', '/'],
];
for (const [from, to, expected] of cases) assert.equal(matchingPath(from, to), expected, `${from} to ${to}`);

for (const { title, jobs } of SAME_CHANGE) assert(jobs.some((j) => j.provider === 'Cloudflare'), `${title} needs a Cloudflare job`);
assert.deepEqual(SITES.map((s) => s.key), ['cloudflare', 'bunny', 'google', 'aws', 'azure', 'vercel', 'fastly']);

// Without the build's setting this is the main site, which has every page
const { isMain, notOnThisSite, ownPerfTest, DELAY_TYPE } = await import('../src/lib/provider.ts');
assert(isMain && DELAY_TYPE === 'CloudflareDelay' && !notOnThisSite('/ai/') && ownPerfTest('aws-storage-enam-upload-10kb'));

// Load balancer and Cloud Armor changes take minutes: a normal run in progress is neither slow nor the figure to show
const { jobHealth, shownRun } = await import('../src/data/jobHealth.ts');
const running = (internalJobName, currentRunLengthMs) => ({ internalJobName, currentRunLengthMs, currentRunStatus: 'Undeployed', lastRunStatus: 'Deployed', lastRunLengthMs: 1, predictedDelayLengthMs: currentRunLengthMs, predictedRunStatus: 'Undeployed' });
assert.equal(jobHealth(running('googlelb', 180_000)), 'good');
assert.equal(jobHealth(running('googlelb', 301_000)), 'elevated');
assert.equal(jobHealth(running('dns', 31_000)), 'elevated');
assert.equal(shownRun(running('googlelb', 180_000)).length, 1);
assert.equal(shownRun(running('googlelb', 301_000)).length, 301_000);
assert.equal(shownRun(running('dns', 6_000)).length, 6_000);

// A job that started today is compared by today's figure, not left out until it has a full day
const { compareChanges } = await import('../src/lib/providers.ts');
const point = (jobName, medianRunLength) => ({ jobName, medianRunLength });
const [purge] = compareChanges([point('purge', 400), point('purge', 300), point('purge', 500)], [point('purge', 9), point('googlepurge', 2800), point('awspurge', null)]);
assert.deepEqual(purge.results.map((r) => [r.provider, r.ms]), [['Cloudflare', 400], ['Google', 2800]]);

console.log(`sites: ${cases.length} switches checked`);
