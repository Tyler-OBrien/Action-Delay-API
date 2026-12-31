import { resolveTopics } from '../src/lib/compare/stories.ts';
import { isLifetime, runLifetime } from '../src/lib/compare/lifetime.ts';
import assert from 'node:assert/strict';
import { buildPresets, buildCuratedPresets, groupLocationsByRegion, curatedMetrics } from '../src/lib/compare/presets.ts';
import { CURATED, discoveryQuery, discoveryResult } from '../src/lib/compare/curated.ts';
import { resolveStories } from '../src/lib/compare/stories.ts';
import { delayComparisons } from '../src/lib/compare/discovery.ts';
import { validateSpec } from '../src/lib/compare/spec.ts';
import { buildQuery, runCompare } from '../src/lib/compare/gql.ts';
import { DELAY_TYPES } from '../src/data/sites.ts';
import { computeFacts, highlights } from '../src/lib/compare/facts.ts';
const base = process.env.ADP_API_URL ?? 'https://delay.cloudflare.chaika.me';
const endpoint = process.env.ADP_GRAPHQL_URL ?? `${base}/api/internal/graphql`;
const get = async path => { const r = await fetch(base + path); assert(r.ok, `${path}: ${r.status}`); return (await r.json()).data; };
const [perfJobs, aiJobs, locations, ...changeJobs] = await Promise.all(['Perf', 'ai'].map(t => get(`/v2/jobs/type/${t}`)).concat(get('/v2/locations'), DELAY_TYPES.map(t => get(`/v2/jobs/type/${t}`))));
const delayJobs = [...new Map(changeJobs.flat().map(job=>[job.internalJobName,job])).values()];
const discovery = await fetch(endpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: discoveryQuery(CURATED) }) }).then(r => r.json());
assert(!discovery.errors, JSON.stringify(discovery.errors));
const presets = [...buildPresets({ delayJobs, perfJobs, aiJobs, locationsByRegion: groupLocationsByRegion(locations) }), ...buildCuratedPresets(discoveryResult(discovery.data, CURATED))];
assert.equal(resolveTopics(presets).flatMap(t => t.options).length, presets.length, "Every preset accessible through a topic");
const stories = resolveStories(presets);
assert.equal(stories.length, 6, 'All featured stories must resolve');
assert.deepEqual(delayComparisons().map(c => c.id).filter(id => !presets.some(p => p.id === id)), [], 'Every comparison linked from the Delay page exists');
const featured = new Set(stories.flatMap(s => s.options.map(p => p.id)));
const cases = presets.flatMap(p => [p, ...(curatedMetrics().find(c => c.id === p.id)?.metrics ?? []).filter(m => m.metric !== p.spec.series[0].metric).map(m => ({ ...p, id: `${p.id}:${m.metric}`, spec: { ...p.spec, series: p.spec.series.map(s => ({ ...s, metric: m.metric, op: m.op })) } }))]);
let failures = 0;
for (const preset of cases) {
  try {
    assert(validateSpec(preset.spec).ok, preset.id);
    assert(buildQuery(preset.spec).aliases.length <= 10);
    const result = isLifetime(preset.spec) ? await runLifetime(preset.spec, endpoint) : await runCompare(preset.spec, endpoint);
    if (isLifetime(preset.spec)) {
      for (const row of (result.lifetimeSummary ?? []).filter(r => r.count > 0)) assert(row.p10Duration <= row.medianDuration && row.medianDuration <= row.p90Duration && row.p90Duration <= row.maxDuration);
      if (process.env.REQUIRE_LIFETIME_SUMMARY === '1') assert(result.lifetimeSummary !== null, 'Lifetime summary API must be deployed');
      console.log(JSON.stringify({ lifetimeSummary: result.lifetimeSummary, directDrops: result.directDrops, summaryUnavailable: result.lifetimeSummaryUnavailable, warnings: result.warnings }));
    }
    const facts = computeFacts(result.series, preset.spec.from, preset.spec.to);
    const populated = facts.series.filter(s => s.buckets > 0);
    if (featured.has(preset.id)) assert(populated.length >= 2, 'Featured comparison needs two populated series');
    assert.equal(new Set(result.series.map(s => s.label)).size, result.series.length, 'Friendly labels must be unique');
    assert(result.series.every(s => s.sourceId), 'Source IDs retained');
    if (preset.id.startsWith('ws-reliability')) assert(populated.filter(s => s.typical > 0).length >= 5, 'Drops per day are not all 0');
    console.log(JSON.stringify({ id: preset.id, populated: populated.length, spread: highlights(facts)?.spread ?? null, movement: populated.map(s => ({ label: s.label, trendPercent: s.trendPercent })) }));
  } catch (e) { failures++; console.error(preset.id, e.message); }
}
assert.equal(failures, 0, `${failures} failed presets`);
console.log(`Passed ${presets.length} presets (${cases.length} metric views) and ${featured.size} featured options.`);
