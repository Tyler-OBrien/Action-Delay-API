// Run each regression with its corresponding behavior disabled, restoring files even on failure.
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
const mutations = [
 ['experiments.ts',"? 'Enterprise' : undefined","? 'Free' : undefined"],
 ['experiments.ts','restricted.every(list=>list.includes(p))','true'],
 ['experiments.ts',"connection:'Fresh connection'","connection:'Connection reuse enabled'"],
 ['experiments.ts',"payloadBytes:10240","payloadBytes:10000"],
 ['experimentComparisons.ts',"'cloudflare-worker-uncached-10kb','bunny-scripts-uncached-10kb'","'cloudflare-pages-uncached-10kb','bunny-scripts-uncached-10kb'"],
 ['experimentComparisons.ts','if (ids.length < 2)','if (ids.length < 1)'],
 ['labels.ts','DNS propagation · Paid','DNS propagation · Enterprise'],
 ['labels.ts',"? 'Paid' : ''","? 'Enterprise' : ''"],
 ['measurement.ts','ranking = Boolean(e &&','ranking = Boolean(true || e &&'],
 ['facts.ts','if (registered) series =','if (false) series ='],
 ['experimentComparisons.ts','probes.map(p=>p.toUpperCase())','probes'],

 ['lifetime.ts','direct.dropsPerDay !== null','true'],
 ['lifetime.ts','d.open >= fullest / 4','true'],
 ['lifetime.ts','wholeDays ? dropsEachDay(own) : []','dropsEachDay(own)'],
 ['lifetime.ts','!addDirect || id !== DIRECT','true'],
 ['lifetime.ts','Math.max(...maxima)','maxima[1]'],
 ['lifetime.ts','row?.p10Duration ?? null','null'],
 ['lifetime.ts','row?.p90Duration ?? null','null'],
 ['lifetime.ts','Math.round(ms / 60000)','Math.floor(ms / 60000)'],

 ['facts.ts','if (caching) series =','if (false) series ='],
 ['curated.ts','if (values.length < 2) return null;','if (values.length < 1) return null;'],

 ['facts.ts','spread / low < 0.02','spread / low < 0.001'],
 ['facts.ts','s.rankingEligible === true &&',''],
 ['presets.ts',' && n !== "cron"',''],
 ['gql.ts','Math.min(points, Math.ceil(days))','points'],
 ['gql.ts','metric.perDay ? MINUTES_PER_DAY : 1','1'],
 ['p90.ts',"op: 'p90' as const","op: 'median' as const"],
 ['p90.ts','maxPoints: 8','maxPoints: 500'],
 ['p90.ts','p.y), 0.5)','p.y), 1)'],
 ['p90.ts'," && s.family !== 'websocketMonitoringMinute'",''],
 ['scale.ts','if (whole) step =','if (false) step ='],
 ['scale.ts','inside(tens).length > 2','true'],
 ['discovery.ts',"TOPICS.filter(t=>t.id!=='propagation')",'TOPICS'],
 ['stories.ts',"presets: ['ws-stability', ","presets: ['ws-by-region', "],
 ['stories.ts',"topics: ['applications', 'compute']","topics: ['applications']"],
 ['experimentComparisons.ts',"'neon-functions-uncached-hello-world',",""],
 ['experiments.ts',"from >= BUNNY_DB_WARM_FROM","from < 0"],
 ['lifetime.ts','row?.medianDuration ?? null','0'],
 ['lifetime.ts','Number(row?.count ?? 0)','0'],
 ['lifetime.ts',"summary.status === 'rejected'",'false'],
 ['lifetime.ts','reports: Number(p.count)','reports: 0'],

 ['scale.ts','if (unit === "ms") return formatMs(value);','if (unit === "ms") return String(value);'],
 ['scale.ts','return `${value.toLocaleString','return `broken ${value.toLocaleString'],
 ['scale.ts','return "—";','return "null";'],
 ['scale.ts','if (unit === "kb")','if (unit === "unsupported")'],
 ['catalog.ts','label: "Connection Duration", unit: "ms", direction: "higher"','label: "Connection Duration", unit: "ms", direction: "lower"'],
 ['facts.ts','(sorted.length - 1) * q','0 * q'],
 ['facts.ts','a.direction === "higher"','a.direction === "lower"'],
 ['facts.ts','s.direction !== "neutral"','true'],
 ['facts.ts','s.unit === series[0].unit','true'],
 ['facts.ts','s.comparisonKey === series[0].comparisonKey','true'],
 ['facts.ts','!facts?.mixedIntervals','true'],
 ['facts.ts','p.overlappingBuckets >= 5','true'],
 ['facts.ts','const best = ranked.filter(s => s.typical === ranked[0].typical);','const best = ranked.slice(0, 1);'],
 ['facts.ts','widths[i] === narrowest','widths[i] !== narrowest'],
 ['stories.ts','resolveStories(presets)[0]?.options[0] ?? presets[0] ?? null','null'],
 ['gql.ts','(s.filters?.[s.groupBy] ?? []).map((v) => [v, []])','[]'],
 ['gql.ts','sourceId: value,','sourceId: "",'],
 ['gql.ts','label: sourceLabel(s.family, value)','label: value'],
];
for (const [file, before, after] of mutations) {
 const path = `src/lib/compare/${file}`, original = readFileSync(path,'utf8');
 assert(original.includes(before), `Mutation target missing: ${before}`);
 try {
  writeFileSync(path, original.replace(before,after));
  const run = spawnSync(process.execPath,['--loader','./scripts/compare-loader.mjs','scripts/compare-logic.mjs'],{encoding:'utf8'});
  assert.notEqual(run.status,0,`Regression did not catch ${file}: ${before}`);
 } finally { writeFileSync(path,original); }
}
console.log(`${mutations.length} regression mutations detected; all files restored.`);
