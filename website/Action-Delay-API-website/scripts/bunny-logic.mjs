// The Bunny build's own parts: its API address, which pages and tests it has, and the cache it keeps in memory.
import assert from 'node:assert/strict';
globalThis.__SITE__ = 'bunny'; // what astro.config.mjs sets for this build
const { API_URL, DELAY_TYPE, notOnThisSite, ownPerfTest } = await import('../src/lib/provider.ts');
assert.equal(API_URL, 'https://api.bunny.chaika.me');
assert.equal(DELAY_TYPE, 'BunnyDelay');
assert(notOnThisSite('/ai/') && notOnThisSite('/api/compare/narrate') && !notOnThisSite('/api/overview/delay'));
assert(!notOnThisSite('/api/compare'), 'job pages draw their charts from it');
assert(ownPerfTest('bunny-scripts-uncached-10kb') && !ownPerfTest('aws-lambda-uncached-hello-world'));

const { DELAY_CATEGORIES, PROPAGATION_DELAY_JOBS } = await import('../src/data/jobCategories.ts');
const listed = DELAY_CATEGORIES.flatMap((category) => category.items.map((item) => item.jobName));
for (const job of PROPAGATION_DELAY_JOBS) assert(listed.includes(job), `${job} has no category`);

const { edgeCache } = await import('../src/lib/servedFromServer.ts');
const cache = edgeCache(), key = (name) => new Request(`https://cache.internal/${name}`);
const answer = (body, seconds) => new Response(body, { headers: { 'content-type': 'application/json', 'cache-control': `public, s-maxage=${seconds}` } });
await cache.put(key('a'), answer('1', 60));
for (let i = 0; i < 2; i++) assert.equal(await (await cache.match(key('a'))).text(), '1', 'an answer can be read more than once');
assert.equal((await cache.match(key('a'))).headers.get('content-type'), 'application/json');
await cache.put(key('over'), answer('2', 0));
assert.equal(await cache.match(key('over')), undefined, 'an answer past its time is not used');
for (let i = 0; i < 200; i++) await cache.put(key(`n${i}`), answer('3', 60));
assert.equal(await cache.match(key('a')), undefined, 'the oldest answer makes room');
assert(await cache.match(key('n199')));
console.log('bunny: build switches and memory cache checked');
