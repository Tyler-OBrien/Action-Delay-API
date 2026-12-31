import assert from 'node:assert/strict';
import { formatValue, rawValue } from '../src/lib/compare/scale.ts';
import { computeFacts, highlights, quantile } from '../src/lib/compare/facts.ts';
import { FAMILIES } from '../src/lib/compare/catalog.ts';
import { STORIES, TOPICS, initialPreset, menuParts, resolveStories, storyIsActive } from '../src/lib/compare/stories.ts';
import { runCompare, buildQuery } from '../src/lib/compare/gql.ts';
import { sourceLabel } from '../src/lib/compare/labels.ts';
import { CURATED, curatedSpec } from '../src/lib/compare/curated.ts';
for (const [n, expected] of [[999,'999 ms'],[1000,'1.00 s'],[60000,'1.00 min'],[3600000,'1.00 h'],[1610,'1.61 s'],[0,'0 ms']]) assert.equal(formatValue(n,'ms'), expected);
assert.equal(rawValue(1610,'ms'),'1,610 ms');
for (const unit of ['ms','count','mhz','kb','kbps','iops','score']) {
  for (const n of [null,NaN,Infinity,-Infinity]) { assert.equal(formatValue(n,unit),'—'); assert.equal(rawValue(n,unit),'—'); }
  assert(!formatValue(0,unit).includes('—'));
}
assert.equal(formatValue(1024,'kb'),'1.0 MiB');
assert.equal(formatValue(1048576,'kbps'),'1.0 GiB/s');
assert.equal(formatValue(2000,'mhz'),'2000 MHz');
assert.equal(formatValue(100,'score'),'100');
assert.equal(formatValue(100,'count'),'100');
assert(FAMILIES.every(f => f.metrics.every(m => ['lower','higher','neutral'].includes(m.direction))));
assert.equal(FAMILIES.find(f=>f.id==='websocketMonitoring').metrics[0].direction,'higher');
const series = (label, values, overrides={}) => ({ label, sourceId:label, unit:'ms', direction:'lower', comparisonKey:'latency', rankingEligible:true, measurementContext:'test', intervalMinutes:1, tier:'raw', points:values.map((y,x)=>({x,y})), ...overrides });
const facts = (a,b) => computeFacts([a,b],'2026-01-01','2026-01-02');
const a = series('a',[1,2,3,4,5]), b = series('b',[5,5,5,5,5]);
assert.equal(quantile([1,2,3,4,5],.1),1.4);
assert.equal(quantile([1,2,3,4,5],.9),4.6);
assert.equal(quantile([], .1),null);
let h = highlights(facts(a,b));
assert.equal(h.best[0].label,'a'); assert.equal(h.consistent[0].label,'b'); assert.equal(h.spread,2);
assert.equal(highlights(facts({...a,direction:'neutral'},{...b,direction:'neutral'})),null);
assert.equal(highlights(facts({...a,direction:'higher'},{...b,direction:'higher'})).best[0].label,'b');
for (const override of [{direction:'neutral'},{unit:'score'},{comparisonKey:'score'},{intervalMinutes:2},{points:[]},{points:[{x:0,y:1}]}]) assert.equal(highlights(facts(a,{...b,...override})),null);
assert.equal(highlights(facts(a,{...b,points:b.points.map(p=>({...p,x:p.x+100}))})),null);
assert.equal(highlights(facts(b,{...b,label:'c'})).best.length,2);
const presets = STORIES.flatMap(s=>s.presets.map(id=>({id,spec:{},label:id})));
assert.equal(initialPreset(presets).id,STORIES[0].presets[0]);
assert.equal(resolveStories(presets).length,6);
assert.equal(initialPreset([]),null);
assert.equal(initialPreset(presets.filter(p=>!STORIES[0].presets.includes(p.id))).id,STORIES[1].presets[0]);
assert.equal(initialPreset([{id:'fallback'}]).id,'fallback');
const spec = { from:'2026-01-01T00:00:00Z', to:'2026-01-01T01:00:00Z', series:[{family:'perf',metric:'averageResponseLatency',op:'median',groupBy:'jobName',filters:{jobName:['fastly-compute-uncached-10kb','missing']}}] };
const result = await runCompare(spec,'mock',async()=>new Response(JSON.stringify({data:{s0:{tier:'raw',intervalMinutes:1,points:[{time:'2026-01-01T00:05:00Z',jobName:'fastly-compute-uncached-10kb',medianAverageResponseLatency:1610}]}}})));
assert.equal(result.series.length,2); assert.equal(result.series[1].points.length,0);
assert.equal(result.series[0].sourceId,'fastly-compute-uncached-10kb');
assert.equal(result.series[0].label,sourceLabel('perf',result.series[0].sourceId));
const regional = buildQuery({...spec,series:[{...spec.series[0],groupBy:undefined,filters:{jobName:['x'],locationName:['y']},family:'perfLocations',metric:'responseLatency'}]});
assert(!regional.query.split('points {')[1].includes('locationName'));
const {roundTicks,logTicks}=await import('../src/lib/compare/scale.ts');
const texts=(ticks)=>ticks.map(t=>t.text);
assert.deepEqual(texts(roundTicks(27,'ms',6)),['0','5 ms','10 ms','15 ms','20 ms','25 ms','30 ms']);
assert.deepEqual(texts(roundTicks(30,'ms',6)).at(-1),'30 ms','No empty step above a value that is a step itself');
assert.deepEqual(texts(roundTicks(305000,'ms',6)),['0','1 min','2 min','3 min','4 min','5 min','6 min']);
assert.deepEqual(texts(roundTicks(1300,'ms',4)),['0','0.5 s','1 s','1.5 s']);
assert.deepEqual(texts(roundTicks(3*1048576,'kbps',4)),['0','1 GiB/s','2 GiB/s','3 GiB/s']);
assert.deepEqual(texts(roundTicks(11000,'score',6)),['0','2,000','4,000','6,000','8,000','10,000','12,000']);
assert.deepEqual(texts(roundTicks(3,'count',6,true)),['0','1','2','3'],'No half errors');
assert.deepEqual(texts(roundTicks(0.03,'count',4)),['0','0.01','0.02','0.03'],'Averages can be small');
assert.equal(roundTicks(0,'ms',4).length>1,true);
for(const unit of ['ms','kb','kbps','score','iops','mhz','count']) for(const max of [0.4,3,17,999,1000,61000,5e6,9e7]) {
 const ticks=roundTicks(max,unit,6);
 assert.equal(ticks[0].value,0);assert(ticks.at(-1).value>=max*(1-1e-9)&&ticks.length<=7,`${unit} ${max}`);
 assert.equal(new Set(texts(ticks)).size,ticks.length,`${unit} ${max}: every step has its own text`);
}
assert.deepEqual(texts(logTicks(20,90000,'ms')),['100 ms','1 s','10 s','1 min']);
assert.deepEqual(texts(logTicks(500,40000,'ms')),['500 ms','1 s','2 s','5 s','10 s','30 s']);

const {p90Spec,runP90}=await import('../src/lib/compare/p90.ts');
const day=(n)=>new Date(Date.UTC(2026,0,1+n)).toISOString();
const p90From={from:day(0),to:day(5),series:[{family:'perfLocations',metric:'responseLatency',op:'median',groupBy:'jobName',filters:{jobName:['a','b','missing']}}]};
let asked;
const p90s=await runP90(p90From,'mock',async(_url,init)=>{asked=JSON.parse(init.body);return new Response(JSON.stringify({data:{s0:{tier:'h12',intervalMinutes:1440,points:[[0,'a',20],[1,'a',900],[2,'a',22],[0,'b',50]].map(([n,jobName,p90ResponseLatency])=>({time:day(n),jobName,p90ResponseLatency}))}}}));});
assert(asked.query.includes('p90ResponseLatency')&&!asked.query.includes('median'));assert.equal(asked.variables.mp0,8);
assert.deepEqual([...p90s],[['s0:a',22],['s0:b',50]],'One bad day does not set it, and a test without readings has none');
assert.equal((await runP90(p90From,'mock',async()=>{throw new Error('down');})).size,0,'The comparison still shows without it');
assert.equal(p90Spec({...p90From,series:[{...p90From.series[0],op:'avg'}]}),null);
assert.equal(p90Spec({...p90From,series:[{family:'yabs',metric:'geekbenchmulti',op:'median',groupBy:'source',filters:{source:['pages']}}]}),null,'A score has no slow end');
assert.equal(p90Spec({...p90From,series:[{family:'websocketMonitoringMinute',metric:'medping',op:'median',groupBy:'source',filters:{source:['Bunny']}}]}),null);
console.log('Compare logic checks passed.');

// Measurement purpose and sparse lifetime reports.
const { measurement } = await import('../src/lib/compare/measurement.ts');
const { buildPresets } = await import('../src/lib/compare/presets.ts');
const { resolveTopics } = await import('../src/lib/compare/stories.ts');
const { runLifetime, isLifetime } = await import('../src/lib/compare/lifetime.ts');
assert.equal(measurement('workersDelay','runLength','median','cron').rankingEligible,false);
assert.notEqual(measurement('workersDelay','runLength','median','cron').comparisonKey,measurement('workersDelay','runLength','median','worker').comparisonKey);
assert.equal(measurement('websocketMonitoring','duration','median','Bunny').rankingEligible,false);
assert.equal(highlights(facts({...a,rankingEligible:false},{...b,rankingEligible:false})),null);
const delayPresets = buildPresets({delayJobs:['worker','wfp','cron','workerlogs'].map(internalJobName=>({internalJobName,jobName:internalJobName})),perfJobs:[],aiJobs:[],locationsByRegion:new Map()});
assert(!delayPresets.find(p=>p.id==='delay-workers').spec.series[0].filters.jobName.includes('cron'));
assert(delayPresets.find(p=>p.id==='delay-cron').description.includes('once per minute'));
assert(sourceLabel('workersDelay','cron').includes('once-per-minute'));
assert.equal(resolveTopics(delayPresets)[0].id,'propagation');
assert.equal(resolveTopics(delayPresets).flatMap(t=>t.options).length,delayPresets.length);
assert.equal(STORIES.find(s=>s.id==='websockets').presets[0],'ws-stability');
const lifetimeSpec = {from:'2026-08-01T06:00:00Z',to:'2026-08-04T12:00:00Z',series:[{family:'websocketMonitoring',metric:'duration',op:'median',groupBy:'source',filters:{source:['A','B','missing']}}]};
assert(isLifetime(lifetimeSpec));
const fakeLifetime = async (_url, init) => {
 const {query,variables} = JSON.parse(init.body);
 assert.equal(variables.from,lifetimeSpec.from);
 assert.equal(variables.to,lifetimeSpec.to);
 if (query.includes('LifetimeSummary')) return new Response(JSON.stringify({data:{summary:[{source:'A',medianDuration:100,count:11,lastReportedAt:'2026-08-03T12:00:00Z'},{source:'B',medianDuration:5,count:1,lastReportedAt:'2026-08-02T12:00:00Z'}]}}));
 assert(query.includes('daily: true'));
 return new Response(JSON.stringify({data:{daily:{tier:'raw',intervalMinutes:1440,points:[{time:'2026-08-01T00:00:00Z',source:'A',medianDuration:100,count:10},{time:'2026-08-03T00:00:00Z',source:'A',medianDuration:900,count:1},{time:'2026-08-02T00:00:00Z',source:'B',medianDuration:5,count:1}]}}}));
};
const lifetime = await runLifetime(lifetimeSpec,'mock',fakeLifetime);
assert.equal(lifetime.lifetimeSummary[0].medianDuration,100); // bucket medians would yield 500
assert.equal(lifetime.lifetimeSummary[0].count,11);
assert.equal(lifetime.lifetimeSummary[2].medianDuration,null);
assert.equal(lifetime.lifetimeSummary[2].count,0);
assert.equal(lifetime.series[0].points.length,2); // retain partial first day and leave missing day absent
assert.equal(lifetime.series[0].points[0].reports,10);
const unavailable = await runLifetime(lifetimeSpec,'mock',async(url,init)=>JSON.parse(init.body).query.includes('LifetimeSummary') ? new Response(JSON.stringify({errors:[{message:'not deployed'}]})) : fakeLifetime(url,init));
assert.equal(unavailable.lifetimeSummary,null);
assert.equal(unavailable.lifetimeSummaryUnavailable,true);
assert.equal(unavailable.series[0].points.length,2);
console.log('Topic, measurement and lifetime checks passed.');

assert.equal(highlights(facts(series('a',[100,100,100,100,100]),series('b',[101,101,101,101,101]))).weakSeparation,true);

const { CACHE_COMPARISONS, cachingComparison } = await import('../src/lib/compare/caching.ts');
const { buildCuratedPresets } = await import('../src/lib/compare/presets.ts');
const cacheSources = CACHE_COMPARISONS.flatMap(c => c.sources.map(s => s.id));
const cachePresets = buildCuratedPresets(new Map([['perf',new Set(cacheSources)]]));
assert(cachePresets.some(p=>p.id==='cache-r2'));
assert(cachePresets.some(p=>p.id==='cache-kv'));
assert.equal((Date.parse(cachePresets[0].spec.to)-Date.parse(cachePresets[0].spec.from))/86400000,7);
const onlyKV = buildCuratedPresets(new Map([['perf',new Set(cacheSources.filter(id=>id.includes('-kv-')||id==='cloudflare-r2-cached-10kb'))]]));
assert(onlyKV.some(p=>p.id==='cache-kv'));
assert(!onlyKV.some(p=>p.id==='cache-r2'));
assert(!buildCuratedPresets(new Map([['perf',new Set()]])).some(p=>p.id==='cache-r2'));
for (const c of CACHE_COMPARISONS) {
 const lines = c.sources.map((source,i)=>series(source.label,[10+i*10,11+i*10,12+i*10,13+i*10,14+i*10],{sourceId:source.id,...measurement('perf','averageResponseLatency','median',source.id)}));
 const result = facts(...lines);
 assert(highlights(result));
 assert.equal(result.pairs[0].overlappingBuckets,5);
 assert.equal(result.series[0].sourceId,c.sources[0].id);
 assert(!cachingComparison([lines[0],lines[0]]));
 assert(!cachingComparison([lines[0]]));
 assert(!cachingComparison(lines.map(s=>({...s,comparisonKey:s.comparisonKey.replace(':median:',':avg:')}))));
}
assert(sourceLabel('perf','cloudflare-r2-cached-10kb').includes('Cache API enabled'));
assert(sourceLabel('perf','cloudflare-kv-uncached-10kb').includes('60-second cache TTL'));
const mixedCache = CACHE_COMPARISONS.map(c=>series(c.id,[10,11,12,13,14],{sourceId:c.sources[0].id,...measurement('perf','averageResponseLatency','median',c.sources[0].id)}));
assert.equal(highlights(facts(...mixedCache)),null);
const jobs = [
 'cloudflare-kv-cached-10kb','cloudflare-kv-uncached-100b','cloudflare-kv-uncached-10kb','cloudflare-kv-uncached-1mb',
 ...['enam','eeur','weur'].map(r=>`cloudflare-d1-${r}-worker`),'cloudflare-d1-enam-worker-storageselect',
 ...['enam','eeur','weur'].map(r=>`cloudflare-r2-${r}-upload-10kb`),
 ...['enam','eeur'].map(r=>`cloudflare-r2-${r}-upload-worker-10kb`),
].map(internalJobName=>({internalJobName,jobName:internalJobName}));
const axisPresets = buildPresets({delayJobs:[],perfJobs:jobs,aiJobs:[],locationsByRegion:new Map()});
const payload = axisPresets.find(p=>p.breakdown==='Payload sizes');
assert.deepEqual(payload.spec.series[0].filters.jobName.sort(),['cloudflare-kv-uncached-100b','cloudflare-kv-uncached-10kb','cloudflare-kv-uncached-1mb'].sort());
assert(payload.description.includes('60 seconds'));
for (const p of axisPresets.filter(p=>p.breakdown==='Regions')) {
 assert.equal(p.spec.series.length,3);
 assert(p.spec.series.every(s=>s.family==='perfLocations' && s.filters.locationName.length>0 && !s.groupBy));
 assert(!p.spec.series.flatMap(s=>s.filters.jobName).some(id=>id.includes('storageselect')||id.includes('upload-worker')));
}
assert.equal(axisPresets.filter(p=>p.breakdown==='Regions').length,2);
console.log('Caching and single-axis comparison checks passed.');

const { formatLifetimeDuration } = await import('../src/lib/compare/lifetime.ts');
for (const [ms, expected] of [[null,'—'],[NaN,'—'],[Infinity,'—'],[0,'0 s'],[999,'999 ms'],[1000,'1 s'],[60000,'1 min'],[3600000,'1 h'],[12420000,'3 h 27 min'],[3599999,'1 h'],[86400001,'24 h'],[172800000,'2 d'],[241500000,'2 d 19 h'],[945525348,'10 d 23 h']]) assert.equal(formatLifetimeDuration(ms),expected);
// The longest lifetime can come back in two parts of the window.
const extended = await runLifetime(lifetimeSpec,'mock',async(url,init)=>JSON.parse(init.body).query.includes('LifetimeSummary') ? new Response(JSON.stringify({data:{summary:[{source:'A',medianDuration:3600000,p10Duration:0,p90Duration:86400000,count:7}],longest:{points:[{source:'A',maxDuration:90000000},{source:'B',maxDuration:5},{source:'A',maxDuration:80000000}]}}})) : fakeLifetime(url,init));
assert.deepEqual(['p10Duration','p90Duration','maxDuration'].map(k=>extended.lifetimeSummary[0][k]),[0,86400000,90000000]);
assert.equal(extended.lifetimeSummary[2].maxDuration,null);
// Drops per connection per day come from the minute table, weighted by how many minutes each point sums up.
const { dropsPerDay } = await import('../src/lib/compare/lifetime.ts');
assert.equal(dropsPerDay([{count:14400,avgSessionsended:1/1440,avgConnections:1},{count:43200,avgSessionsended:3/1440,avgConnections:1}]),2.5);
assert.equal(dropsPerDay([{count:14400,avgSessionsended:0,avgConnections:3}]),0);
assert.equal(dropsPerDay([{count:1440,avgSessionsended:0,avgConnections:3}]),null); // a source added hours ago
assert.equal(dropsPerDay([]),null);
const dropsMock = async(url,init)=>{const q=JSON.parse(init.body).query;return q.includes('query Drops')?new Response(JSON.stringify({data:{minutes:{points:[{source:'A',count:14400,avgSessionsended:3/1440,avgConnections:3}]}}})):fakeLifetime(url,init);};
assert.deepEqual((await runLifetime(lifetimeSpec,'mock',dropsMock)).lifetimeSummary.map(r=>r.dropsPerDay),[1,null,null]);
// Each day on its own, without a day that was hardly watched, and only when the points are whole days.
const { dropsEachDay } = await import('../src/lib/compare/lifetime.ts');
const dayPoint=(time,count,ended)=>({source:'A',time,count,avgSessionsended:ended/1440,avgConnections:1});
assert.deepEqual(dropsEachDay([dayPoint('2026-08-02T00:00:00Z',1440,4),dayPoint('2026-08-01T00:00:00Z',1440,0),dayPoint('2026-08-03T00:00:00Z',100,14)]).map(d=>[new Date(d.x).getUTCDate(),+d.drops.toFixed(6)]),[[1,0],[2,4]]);
for(const [intervalMinutes,expected] of [[1440,1],[1362,0]]) {
 const mock=async(url,init)=>{const q=JSON.parse(init.body).query;if(!q.includes('query Drops'))return fakeLifetime(url,init);assert(q.includes('maxPoints: 4'));
  return new Response(JSON.stringify({data:{minutes:{intervalMinutes,points:[dayPoint('2026-08-01T00:00:00Z',1440,4)]}}}));};
 assert.equal((await runLifetime(lifetimeSpec,'mock',mock)).lifetimeSummary[0].days.length,expected);
}
// Direct is reported next to the sources, never as one of them, unless the comparison names it.
const directMock = watched => async(url,init)=>{const {query:q,variables}=JSON.parse(init.body);
 if(q.includes('query Drops')) return new Response(JSON.stringify({data:{minutes:{points:watched&&variables.source.includes('Direct')?[{source:'Direct',count:14400,avgSessionsended:0,avgConnections:3}]:[]}}}));
 if(q.includes('LifetimeSummary')) return new Response(JSON.stringify({data:{summary:[{source:'A',medianDuration:100,count:11},...(variables.source.includes('Direct')?[{source:'Direct',medianDuration:9,count:4}]:[])]}}));
 assert.equal(variables.source.includes('Direct'),lifetimeSpec.series[0].filters.source.includes('Direct')||variables.source.length===2);return fakeLifetime(url,init);};
const besideDirect = await runLifetime(lifetimeSpec,'mock',directMock(true));
assert.equal(besideDirect.directDrops,4);
assert.deepEqual(besideDirect.lifetimeSummary.map(r=>r.sourceId),['A','B','missing']);
assert.equal((await runLifetime(lifetimeSpec,'mock',directMock(false))).directDrops,null); // not watched, so no drops says nothing
const namesDirect = await runLifetime({...lifetimeSpec,series:[{...lifetimeSpec.series[0],filters:{source:['A','Direct']}}]},'mock',directMock(true));
assert.equal(namesDirect.directDrops,null);
assert(namesDirect.lifetimeSummary.some(r=>r.sourceId==='Direct'&&r.count===4));
console.log('Lifetime quantile, longest, duration and Direct checks passed.');

// Experiment registry and explicit comparisons: configuration is not name parsing.
const { EXPERIMENTS, experiment, experimentLabel, sharedProbes, PROBES } = await import('../src/lib/compare/experiments.ts');
const { EXPERIMENT_COMPARISONS, experimentSpec } = await import('../src/lib/compare/experimentComparisons.ts');
const { validateSpec } = await import('../src/lib/compare/spec.ts');
assert.equal(EXPERIMENTS.size,121,'All supplied performance jobs registered');
assert.equal(new Set([...EXPERIMENTS.values()].map(experimentLabel)).size,EXPERIMENTS.size,'Labels distinguish every experiment');
assert(!/https?:|SecretKey|AccessKey|apikey|Endpoint/.test(JSON.stringify([...EXPERIMENTS.values()])),'Public metadata has no credentials or endpoints');
assert.equal(experiment('cloudflare-worker-uncached-10kb').plan,'Enterprise');
assert.equal(experiment('cloudflare-worker-uncached-10kb-free-plan').plan,'Free');
assert.equal(experiment('cloudflare-worker-uncached-10kb-pro-plan').plan,'Pro');
assert.equal(experiment('cloudflare-worker-uncached-10kb-business-plan').plan,'Business');
assert(sourceLabel('workersDelay','dns').endsWith('Paid'));
assert(sourceLabel('workersDelay','dnsfree').endsWith('Free'));
assert(sourceLabel('websocketMonitoring','Cloudflare').endsWith('Paid'));
assert(sourceLabel('websocketMonitoring','Cloudflare-free').endsWith('Free'));
assert(!sourceLabel('websocketMonitoring','Bunny').includes('Enterprise'));
assert.equal(experiment('cloudflare-worker-cached-10kb').payloadBytes,10240);
assert.equal(experiment('cloudflare-pages-uncached-10kb').payloadBytes,10000);
assert.equal(experiment('cloudflare-pages-uncached-10kb').topic,'assets');
assert.equal(experiment('cloudflare-workerassets-binding-uncached-10kb').topic,'assets');
assert.equal(experiment('googlecloud-sql-uncached-hello-world').probes,null);
assert(experiment('googlecloud-sql-uncached-hello-world').backend.includes('us-central1'));
assert.equal(experiment('cloudflare-worker-uncached-hello-world-nokeepalive').warmup,'No probe warmup');
assert.equal(experiment('cloudflare-worker-uncached-hello-world-nokeepalive').connection,'Fresh connection');
const protocols=EXPERIMENT_COMPARISONS.find(c=>c.id==='perf-http3').sources;
assert.equal(protocols.length,8);
assert(protocols.every(id=>experiment(id).connection==='Fresh connection' && experimentLabel(experiment(id)).includes(id.includes('http3') ? 'HTTP/3' : 'HTTP/2')));
assert.equal(experiment('cloudflare-kv-uncached-10kb').cache,'60-second cache TTL');
assert.equal(experiment('bunny-scripts-uncached-10kb').network,'IPv4');
assert(experiment('cloudflare-r2-uploadanddownload-enam-worker-10kb').note.includes('parameter presence'));
assert.deepEqual(sharedProbes(['aws-storage-enam-upload-10kb','xenyth-os-iad-upload-10kb']),PROBES.enam);
assert.deepEqual(sharedProbes(['aws-storage-enam-upload-10kb','backblaze-b2-wnam-upload-10kb']),[]);
assert.deepEqual(sharedProbes(['unknown']),[]);
for(const op of ['download','upload']) {
 const east=experimentSpec(EXPERIMENT_COMPARISONS.find(c=>c.id===`perf-variant-object-storage-${op}-enam-10kb`),null).series[0].filters;
 assert.equal(east.locationName.length,6,'Every storage in US East is measured from the same six locations');assert(east.jobName.includes(`fly-tigris-enam-${op}-10kb`) && !east.jobName.includes(`fly-tigris-${op}-10kb`));
}
assert.equal(sharedProbes(['cloudflare-worker-uncached-10kb','fastly-compute-uncached-10kb']),null);
const allPresets = buildPresets({delayJobs:[],perfJobs:[...EXPERIMENTS.keys(),'new-worker-uncached-10kb'].map(internalJobName=>({internalJobName,jobName:internalJobName})),aiJobs:[],locationsByRegion:new Map()});
assert(allPresets.every(p=>!p.spec.series.flatMap(s=>s.filters.jobName).includes('new-worker-uncached-10kb')));
const edge=allPresets.find(p=>p.id==='perf-variant-compute-functions-uncached-10kb');
assert.deepEqual(edge.spec.series[0].filters.jobName,['cloudflare-worker-uncached-10kb','bunny-scripts-uncached-10kb','fastly-compute-uncached-10kb','vercel-functions-uncached-10kb']);
assert(edge.experiments.every(e=>e.topic==='compute'));
for (const c of EXPERIMENT_COMPARISONS) {
 const spec=experimentSpec(c,null);
 assert(spec && validateSpec(spec).ok,c.id);
 assert(buildQuery(spec).aliases.length<=10);
 assert(spec.series.every(s=>(s.filters.locationName??[]).every(p=>p===p.toUpperCase())),'GraphQL location names are uppercase');
 if(c.regional) assert.equal(new Set(spec.series.map(s=>s.label)).size,spec.series.length);
 assert.equal(experimentSpec(c,new Set([c.sources[0]])),null);
 assert(!buildQuery(spec).query.includes('points { time locationName'));
}
const line=(id,locations)=>series(id,[10,11,12,13,14],{...measurement('perfLocations','responseLatency','median',id,locations)});
assert(highlights(facts(line('aws-storage-enam-upload-10kb',PROBES.enam),line('xenyth-os-iad-upload-10kb',PROBES.enam))));
assert.equal(highlights(facts(line('aws-storage-enam-upload-10kb'),line('xenyth-os-iad-upload-10kb'))),null,'Different probe cohorts cannot rank');
assert.equal(highlights(facts(line('cloudflare-r2-enam-upload-10kb'),line('cloudflare-r2-weur-upload-10kb'))),null);
assert.equal(highlights(facts(line('cloudflare-pages-uncached-10kb'),line('fastly-compute-uncached-10kb'))),null);
assert.equal(measurement('perf','averageResponseLatency','median','new-worker-uncached-10kb').rankingEligible,false);
assert.equal(measurement('perfLocations','responseLatency','median','cloudflare-d1-enam-worker-storageselect').rankingEligible,false);
assert.equal(facts(line('cloudflare-worker-uncached-10kb'),line('fastly-compute-uncached-10kb')).series[0].experiment.plan,'Enterprise');
console.log('Experiment definitions, geography, plans, comparison eligibility and GraphQL checks passed.');

assert(highlights(facts(line('cloudflare-r2-enam-upload-10kb',PROBES.enam),line('cloudflare-r2-enam-upload-worker-10kb',PROBES.enam))),'Registered access-method comparison');

assert.equal(experiment('cloudflare-worker-uncached-10kb').requestsPerProbe,5);
assert.equal(experiment('fastly-compute-uncached-10kb').requestsPerProbe,1);

// Compact presentation keeps metadata intact and shares only established values.
const { comparisonPresentation, compactLabels } = await import('../src/lib/compare/presentation.ts');
const present=(ids,locations)=>comparisonPresentation(ids.map(id=>({label:sourceLabel('perfLocations',id),sourceId:id,...measurement('perfLocations','responseLatency','median',id,locations)})));
const compactEdge=present(['cloudflare-worker-uncached-10kb','fastly-compute-uncached-10kb']);
assert.deepEqual(compactEdge.sources.map(s=>s.label),['Cloudflare · Workers','Fastly · Compute']);
assert(compactEdge.shared.some(d=>d.key==='connection'));
assert(!compactEdge.sources[0].details.some(d=>d.key==='connection'));
assert(!compactEdge.shared.some(d=>d.key==='requests'));
assert(compactEdge.sources[0].details.some(d=>d.key==='requests' && d.value==='5'));
const narrowed=present(['aws-storage-enam-upload-10kb','xenyth-os-iad-upload-10kb'],PROBES.enam);
assert.equal(narrowed.sources[0].narrowed,false);
assert.equal(narrowed.sources[1].narrowed,true);
assert(narrowed.sources[1].configured.includes('YYZ'));
assert(narrowed.shared.some(d=>d.key==='probes' && d.locations.length===6));
const simpleSource={sourceId:'a',label:'a',experiment:{...experiment('cloudflare-worker-uncached-10kb'),requestsPerProbe:0,payloadBytes:0,cache:'Not established',backend:'Placement not established'}};
const emptySettings=comparisonPresentation([simpleSource]);
assert(emptySettings.shared.some(d=>d.key==='requests'&&d.value==='0'));
assert(emptySettings.shared.some(d=>d.key==='payload'&&d.value==='0 bytes'));
assert(!emptySettings.shared.some(d=>['cache','backend'].includes(d.key)));
assert.equal(emptySettings.sources[0].note,'');
const mixedPresentation=comparisonPresentation([simpleSource,{sourceId:'unknown',label:'Unknown'}]);
assert.equal(mixedPresentation.shared.length,0);
assert.equal(mixedPresentation.sources[1].note,'No details recorded.');
assert(comparisonPresentation([{sourceId:'awswaf',label:'AWS WAF'}]).sources[0].note.includes('every 30 minutes'),'Delay jobs say what they do');
const normalizedProbes=comparisonPresentation([{...simpleSource,observationScope:'perfLocations:iad,ord'},{...simpleSource,sourceId:'b',observationScope:'perfLocations:ORD,IAD'}]);
assert(normalizedProbes.shared.some(d=>d.key==='probes'));
const cacheLabels=present(['cloudflare-r2-cached-10kb','cloudflare-r2-uncached-10kb']).sources.map(s=>s.label);
assert.deepEqual(cacheLabels,['Cloudflare · R2 · Cache API enabled','Cloudflare · R2 · Direct R2 read']);
const sameSourceLabels=compactLabels([simpleSource,simpleSource]);
assert.equal(new Set(sameSourceLabels).size,2);
const regionalDisplay=present(['cloudflare-r2-enam-upload-10kb','cloudflare-r2-weur-upload-10kb']);
assert(!regionalDisplay.shared.some(d=>d.key==='probes'));
assert(regionalDisplay.sources.every(s=>s.details.some(d=>d.key==='probes')));
console.log('Compact cards, shared settings, coverage exceptions and short labels passed.');

// Shareable Performance views: defaults are implicit, applied custom specs round-trip.
const {parseView,serializeView}=await import('../src/lib/compare/urlState.ts');
const urlPresets=[...allPresets,...buildCuratedPresets(new Map())];
const {curatedMetrics}=await import('../src/lib/compare/presets.ts');
const urlMetrics=curatedMetrics();
const now=Date.now();
const defaultView=parseView(new URLSearchParams(),urlPresets,urlMetrics,now);
assert.equal(serializeView(defaultView,urlPresets,urlMetrics).toString(),'');
assert.equal(defaultView.presetId,STORIES[0].presets[0]);
const wsView=parseView(new URLSearchParams('view=ws-stability&range=2160&history=1'),urlPresets,urlMetrics,now);
assert.equal(wsView.hours,2160);assert(wsView.history);assert(!wsView.notice);
assert.equal(serializeView(wsView,urlPresets,urlMetrics).toString(),'view=ws-stability&range=2160&history=1');
const ciView=parseView(new URLSearchParams('view=yabs-ci-runners&metric=geekbenchsingle'),urlPresets,urlMetrics,now);
assert.equal(ciView.spec.series[0].metric,'geekbenchsingle');
assert.equal(serializeView(ciView,urlPresets,urlMetrics).toString(),'view=yabs-ci-runners&metric=geekbenchsingle');
const fixed=parseView(new URLSearchParams('from=2026-08-01T00:00:00Z&to=2026-08-03T00:00:00Z&range=24'),urlPresets,urlMetrics,now);
assert.equal(fixed.hours,null);assert.equal(fixed.spec.from,'2026-08-01T00:00:00.000Z');
assert(!serializeView(fixed,urlPresets,urlMetrics).has('range'));
const customState={...defaultView,presetId:null,title:'Custom · 東京',spec:{...defaultView.spec,series:[{family:'perfLocations',metric:'responseLatency',op:'median',label:'東京',filters:{jobName:['private-custom'],locationName:['NRT','KIX']}}]}};
const customParams=serializeView(customState,urlPresets,urlMetrics);
assert(!customParams.get('custom').includes('"op"'));
assert(!customParams.get('custom').includes('maxPoints'));
const customRestored=parseView(customParams,urlPresets,urlMetrics,now);
assert(!customRestored.notice);assert.equal(customRestored.title,customState.title);
assert.deepEqual(customRestored.spec.series,customState.spec.series);
assert.equal(serializeView({...defaultView,presetId:null},urlPresets,urlMetrics).toString(),'');
for(const search of ['view=missing','range=3','metric=unknown','custom=%7B','from=bad','history=2','view=ws-stability&view=ws-stability','custom='+encodeURIComponent('x'.repeat(65537))]) {
 const invalid=parseView(new URLSearchParams(search),urlPresets,urlMetrics,now);
 assert(invalid.notice,search.slice(0,60));assert.equal(invalid.presetId,defaultView.presetId);
}
assert.equal(serializeView(defaultView,urlPresets,urlMetrics,new URLSearchParams('utm_source=test&range=168')).toString(),'utm_source=test');
const {readFileSync}=await import('node:fs');
const nav=readFileSync('src/components/Nav.astro','utf8');
assert(nav.includes("label: 'Performance', href: '/perf/'"));assert(!nav.includes("label: 'Compare'"));
assert(readFileSync('src/pages/perf.astro','utf8').includes('<PerfCompare'));assert(readFileSync('src/components/PerfCompare.astro','utf8').includes('<CompareExplorer'));
assert(readFileSync('src/pages/compare.astro','utf8').includes('`/perf/${Astro.url.search}`'));
assert(readFileSync('src/pages/perf/[...internalJobName].astro','utf8').includes('OverTime'));
console.log('Performance routes and URL state checks passed.');

const featuredDelivery=allPresets.find(p=>p.id==='featured-static-delivery');
const featuredApps=allPresets.find(p=>p.id==='featured-hosted-applications');
assert.equal(initialPreset(allPresets).id,'perf-static-cdns');
assert(STORIES.filter(s=>['delivery','applications','storage','databases'].includes(s.id)).every(s=>s.presets.every(id=>allPresets.some(p=>p.id===id))),'Every choice of a card exists');
// Nothing gets lost: a test we run is in a comparison, and a comparison is in the menu of one card.
assert.deepEqual([...EXPERIMENTS.keys()].filter(id=>!EXPERIMENT_COMPARISONS.some(c=>c.sources.includes(id))),['fastly-kv-upload-10kb'],'Only the Fastly KV write is left out: it answers as fast as a response without storage');
const everyPreset=[...allPresets,...buildCuratedPresets(new Map())],cards=resolveStories(everyPreset);
for(const p of everyPreset) assert.equal(cards.filter(c=>c.options.some(o=>o.id===p.id)).length,1,`${p.id} is in one card's menu`);
for(const c of cards){assert.equal(new Set(c.options.map(o=>o.id)).size,c.options.length);assert.equal(c.options[0].id,c.presets[0]);assert(c.options.every(o=>storyIsActive(c,o)));
 assert.deepEqual(menuParts(c.options).flatMap(g=>g.options.map(o=>o.id)).sort(),c.options.map(o=>o.id).sort(),'The parts of a menu have every choice');}
assert(STORIES.flatMap(s=>s.topics).every(t=>TOPICS.some(x=>x.id===t)));
const appsMenu=menuParts(cards.find(c=>c.id==='applications').options);
assert.deepEqual(appsMenu.map(g=>g.label),['Between providers','Within one provider']);
assert(appsMenu[0].options.some(o=>o.id==='perf-us-applications') && appsMenu[1].options.some(o=>o.id==='perf-lambda-languages'));
assert.equal(menuParts(cards.find(c=>c.id==='websockets').options)[0].label,'');
assert.deepEqual(['neon-functions-uncached-hello-world','aws-lambda-uncached-hello-world-go','fastly-compute-uncached-10kb','bunny-scripts-uncached-10kb'].filter(id=>!featuredApps.spec.series[0].filters.jobName.includes(id)),[]);
assert.equal(featuredApps.spec.series[0].filters.locationName.length,9);
assert.equal(featuredDelivery.spec.series[0].filters.jobName.length,8);
assert(featuredDelivery.spec.series[0].filters.jobName.includes('cloudflare-r2-uncached-10kb'));
assert(featuredDelivery.spec.series[0].filters.jobName.includes('cloudflare-kv-cached-10kb'));
assert(!featuredDelivery.spec.series[0].filters.jobName.includes('cloudflare-workerassets-binding-uncached-10kb'));
assert(!featuredDelivery.spec.series[0].filters.jobName.includes('cloudflare-r2-cached-10kb'));
assert.equal(featuredApps.spec.series[0].filters.jobName.length,12);
assert.deepEqual(featuredApps.spec.series[0].filters.locationName,PROBES.apps.map(p=>p.toUpperCase()));
for(const p of [featuredDelivery,featuredApps]) {
 const fs=computeFacts(p.spec.series[0].filters.jobName.map(id=>line(id,p.spec.series[0].filters.locationName)),p.spec.from,p.spec.to);
 assert.equal(highlights(fs),null);
}
const oldEdge=parseView(new URLSearchParams('view='+edge.id),urlPresets,urlMetrics,now);
assert.equal(oldEdge.presetId,edge.id);
assert.equal(serializeView(oldEdge,urlPresets,urlMetrics).get('view'),edge.id);
const ciSet=buildCuratedPresets(new Map([['yabs',new Set(['blacksmith','githubactions'])]])).find(p=>p.id==='yabs-ci-runners');
assert(ciSet.spec.series[0].filters.source.includes('blacksmith'));
assert.equal(sourceLabel('yabs','blacksmith'),'Blacksmith');
const ciWithout=buildCuratedPresets(new Map([['yabs',new Set(['pages','githubactions'])]])).find(p=>p.id==='yabs-ci-runners');
assert(ciWithout && !ciWithout.spec.series[0].filters.source.includes('blacksmith'));
// The free Workers Builds runner sends nothing, so it stays out of the set even if old rows are found, and keeps its name for old links.
const ciFree=buildCuratedPresets(new Map([['yabs',new Set(['workersbuilds','workersbuildsfree'])]])).find(p=>p.id==='yabs-ci-runners');
assert(!ciFree?.spec.series[0].filters.source.includes('workersbuildsfree'));
assert.equal(sourceLabel('yabs','workersbuildsfree'),'Cloudflare · Workers Builds · Free');
const {limitedBenchmarkHistory}=await import('../src/lib/compare/presentation.ts');
assert(limitedBenchmarkHistory({comparisonKey:'yabs:geekbenchmulti:median:hardware-benchmark',buckets:3}));
for(const buckets of [0,5,100]) assert(!limitedBenchmarkHistory({comparisonKey:'yabs:test',buckets}));
assert(!limitedBenchmarkHistory({comparisonKey:'perf:test',buckets:3}));
console.log('Featured delivery/applications, legacy links and Blacksmith checks passed.');

const {resolveDiscovery,discoveryHref,discoveryKey}=await import('../src/lib/compare/discovery.ts');
const navigationPresets=[...urlPresets,...buildPresets({delayJobs:['worker','dns','dnsfree'].map(internalJobName=>({internalJobName,jobName:internalJobName})),perfJobs:[],aiJobs:[],locationsByRegion:new Map([['NA',['IAD']],['EU',['FRA']]])})];
const discovery=resolveDiscovery(navigationPresets,urlMetrics);
assert.equal(new Set(discovery.map(e=>e.key)).size,discovery.length);
assert.equal(discovery.filter(e=>e.curated).length,13);
assert(navigationPresets.every(p=>discovery.some(e=>e.preset.id===p.id)));
assert.equal(new Set(discovery.map(e=>e.title)).size,discovery.length,'No two comparisons share a name');
assert.equal(resolveDiscovery([],[]).length,0);
assert(!resolveDiscovery(navigationPresets,[]).some(e=>e.preset.id==='yabs-ci-runners'&&e.metric==='geekbenchsingle'));
const singleCore=discovery.find(e=>e.preset.id==='yabs-ci-runners'&&e.metric==='geekbenchsingle');
const shortcut=parseView(new URL(discoveryHref(singleCore,navigationPresets,urlMetrics),'https://test').searchParams,navigationPresets,urlMetrics,now);
assert.equal(shortcut.spec.series[0].metric,'geekbenchsingle');
assert.equal(shortcut.hours,4320);
assert(singleCore.searchText.includes('blacksmith'));
assert(discovery.some(e=>e.metric==='speedrw'&&e.searchText.includes('disk throughput')));
assert.equal(discoveryHref(discovery.find(e=>e.preset.id==='perf-static-cdns'),navigationPresets,urlMetrics),'/perf/');
// The view the page used to open with keeps working from old links.
assert.equal(discoveryHref(discovery.find(e=>e.preset.id==='featured-static-delivery'),navigationPresets,urlMetrics),'/perf/?view=featured-static-delivery');
assert.equal(parseView(new URLSearchParams('view=featured-static-delivery'),navigationPresets,urlMetrics,now).presetId,'featured-static-delivery');
const {byTopic,delayComparisons}=await import('../src/lib/compare/discovery.ts');
const listed=byTopic(discovery).flatMap(g=>g.entries),changes=discovery.filter(e=>e.preset.topic==='propagation');
assert(changes.length>0 && listed.length===discovery.length-changes.length,'Every comparison is on one of the two pages');
assert(!listed.some(e=>e.preset.topic==='propagation'));
const onDelay=delayComparisons();
assert(changes.every(e=>onDelay.some(d=>d.id===e.preset.id)));
assert(['propagation-dns','propagation-purge','delay-cron','region-worker'].every(id=>onDelay.some(d=>d.id===id && d.href===`/perf/?view=${id}`)));
assert.equal(discoveryKey('yabs-ci-runners','geekbenchmulti'),'yabs-ci-runners:geekbenchmulti');
console.log('Discovery coverage, search text, metric shortcuts and canonical URLs passed.');

const {BENCHMARK_SOURCES,benchmarkCadence,benchmarkMetricNote,BENCHMARK_METHOD}=await import('../src/lib/compare/benchmarks.ts');
assert.equal(BENCHMARK_SOURCES.pages.configuration,'Default paid Pages build environment');
assert.equal(BENCHMARK_SOURCES.workersbuilds.cadenceMinutes,30);
assert.equal(BENCHMARK_SOURCES.workersbuildsfree.cadenceMinutes,120);
assert.equal(BENCHMARK_SOURCES.blacksmith.cadenceMinutes,360);
assert.equal(BENCHMARK_SOURCES.githubactions.configuration,'Public repository · ubuntu-latest');
assert.equal(BENCHMARK_SOURCES.githubactions.observation,undefined);
assert.equal(BENCHMARK_SOURCES.cfcontainers.capacity,'1 vCPU · 6,144 MiB RAM · 12,000 MB disk');
assert.equal(benchmarkCadence(30),'Every 30 minutes');assert.equal(benchmarkCadence(120),'Every 2 hours');assert.equal(benchmarkCadence(360),'Every 6 hours');
assert.equal(formatValue(12345.67,'iops'),'12,345.67 IOPS');assert.equal(rawValue(1000,'iops'),'1,000 IOPS');
assert.equal(formatValue(0,'iops'),'0 IOPS');
const yabs=FAMILIES.find(f=>f.id==='yabs');
assert.equal(yabs.metrics.find(m=>m.id==='iorw').unit,'iops');
assert.equal(yabs.metrics.find(m=>m.id==='startdelay').zeroIsMissing,true);
assert.equal(yabs.metrics.find(m=>m.id==='geekbenchmulti').label,'Geekbench 6 multi-core');
assert.equal(yabs.dimensions.find(d=>d.id==='colo').label,'Ingestion location');
assert(benchmarkMetricNote('startdelay').includes('commit subject'));
assert(benchmarkMetricNote('startdelay').includes('Nonzero aggregates'));
const {changeNote,BUNNY_DB_WARM_FROM}=await import('../src/lib/compare/experiments.ts');
assert(changeNote(['cloudflare-d1-enam-worker','bunny-database-enam-script'],BUNNY_DB_WARM_FROM-1).includes('31 December 2026, 03:05 UTC'));assert.equal(new Date(BUNNY_DB_WARM_FROM).toISOString(),'2026-12-31T03:05:00.000Z','The text and the time agree');
assert.equal(changeNote(['bunny-database-enam-script'],BUNNY_DB_WARM_FROM),'','Nothing to explain once the chart starts after the change');
assert.equal(changeNote(['cloudflare-d1-enam-worker'],0),'');
const {buildQueueNote}=await import('../src/lib/compare/benchmarks.ts');
assert(buildQueueNote('startdelay',['pages','workersbuilds'],'2026-07-01T00:00:00Z','2026-12-31T00:00:00Z').includes('our own previous build'));
assert.equal(buildQueueNote('startdelay',['pages'],'2026-07-01T00:00:00Z','2026-12-31T00:00:00Z'),'');
assert.equal(buildQueueNote('geekbenchmulti',['workersbuilds'],'2026-07-01T00:00:00Z','2026-12-31T00:00:00Z'),'');
assert.equal(buildQueueNote('startdelay',['workersbuilds'],'2026-10-01T00:00:00Z','2026-11-13T00:00:00Z'),'');
assert.equal(buildQueueNote('startdelay',['workersbuilds'],'2026-12-30T23:00:00Z','2027-01-06T00:00:00Z'),'');
assert(benchmarkMetricNote('geekbenchmulti').includes('Geekbench 6'));
assert(BENCHMARK_METHOD.join(' ').includes('disables iperf'));
const ciPresentation=comparisonPresentation(['pages','githubactions','blacksmith','cfcontainers'].map(sourceId=>({sourceId,label:sourceLabel('yabs',sourceId),...measurement('yabs','geekbenchmulti','median',sourceId)})));
assert(!ciPresentation.sources.some(s=>s.note.includes('No details recorded')));
assert(ciPresentation.sources[2].details.some(d=>d.key==='cadence'&&d.value==='Every 6 hours'));
assert(ciPresentation.sources[3].details.some(d=>d.value.includes('12,000 MB')));
const startSpec={from:'2026-08-01T00:00:00Z',to:'2026-08-02T00:00:00Z',series:[{family:'yabs',metric:'startdelay',op:'median',groupBy:'source',filters:{source:['cfcontainers','githubactions']}}]};
const startResult=await runCompare(startSpec,'mock',async()=>new Response(JSON.stringify({data:{s0:{tier:'raw',intervalMinutes:30,points:[{time:'2026-08-01T01:00:00Z',source:'cfcontainers',medianStartdelay:0},{time:'2026-08-01T01:00:00Z',source:'githubactions',medianStartdelay:1234}]}}})));
assert.equal(startResult.series.find(s=>s.sourceId==='cfcontainers').points.length,0);
assert.equal(startResult.series.find(s=>s.sourceId==='githubactions').points[0].y,1234);
assert(startResult.series[0].metricContext.includes('Zero-valued chart points'));
const startupFacts=computeFacts(startResult.series,startSpec.from,startSpec.to);
assert.equal(highlights(startupFacts),null);assert(startupFacts.series[0].benchmark.configuration.includes('standard-2'));
const iopsView=parseView(new URLSearchParams('view=yabs-ci-runners&metric=iorw'),urlPresets,curatedMetrics(),now);
assert.equal(iopsView.spec.series[0].metric,'iorw');assert(!iopsView.notice);
assert.equal(serializeView(iopsView,urlPresets,curatedMetrics()).get('metric'),'iorw');
console.log('Benchmark source methodology, units, zero startup exclusion and metric URL checks passed.');

for (const metric of ['geekbench7single','geekbench7multi']) {
  const def=yabs.metrics.find(m=>m.id===metric);
  assert.equal(def.unit,'score');assert.equal(def.direction,'higher');assert(def.zeroIsMissing);
  const view=parseView(new URLSearchParams(`view=yabs-ci-runners&metric=${metric}`),urlPresets,curatedMetrics(),now);
  assert.equal(view.spec.series[0].metric,metric);assert(!view.notice);
  assert.equal(serializeView(view,urlPresets,curatedMetrics()).get('metric'),metric);
  const field=def.fields.median;
  let query='';
  const spec={...startSpec,series:[{...startSpec.series[0],metric}]};
  const result=await runCompare(spec,'mock',async(_url,init)=>{query=JSON.parse(init.body).query;return new Response(JSON.stringify({data:{s0:{tier:'raw',intervalMinutes:30,points:[{time:spec.from,source:'cfcontainers',[field]:0},{time:spec.from,source:'githubactions',[field]:1000}]}}}));});
  assert(query.includes(field));assert.equal(result.series.find(s=>s.sourceId==='cfcontainers').points.length,0);
  assert.equal(result.series.find(s=>s.sourceId==='githubactions').points[0].y,1000);
  assert.notEqual(measurement('yabs',metric,'median','pages').comparisonKey,measurement('yabs','geekbenchmulti','median','pages').comparisonKey);
}
assert.equal(parseView(new URLSearchParams('view=yabs-ci-runners'),urlPresets,curatedMetrics(),now).spec.series[0].metric,'geekbenchmulti');
console.log('Geekbench 6/7 metrics, missing scores and saved views passed.');

const gbSeries=(id,metric,values)=>series(id,values,{unit:'score',direction:'higher',...measurement('yabs',metric,'median',id)});
assert.equal(highlights(facts(gbSeries('pages','geekbench7multi',[1,2,3,4,5]),gbSeries('githubactions','geekbench7multi',[6,7,8,9,10]))).best[0].sourceId,'githubactions');
assert.equal(highlights(facts(gbSeries('pages','geekbenchmulti',[1,2,3,4,5]),gbSeries('githubactions','geekbench7multi',[6,7,8,9,10]))),null);


const {endingCode,endingCounts,endingLabel,runEndings}=await import('../src/lib/compare/endings.ts');
const endings=endingCounts([{source:'Bunny',closecode:'NormalClosure',count:3},{source:'Bunny',closecode:'Empty',count:1},{source:'Bunny',closecode:'',count:1},{source:'Bunny',closecode:'NewCode',count:5}],['Bunny','absent']);
assert.equal(endings.rows[0].total,10);assert.equal(endings.rows[0].cells.find(c=>c.code==='').percent,20);
assert.equal(endings.categories.find(c=>c.code==='').rawCodes.length,2);
assert(endings.rows[1].cells.every(c=>c.count===0&&c.percent===null));
assert.equal(endingCode('Disconnected'),'');
assert.equal(sourceLabel('websocketMonitoringMinute','Direct'),'Direct (no CDN)');
assert.equal(sourceLabel('websocketMonitoringMinute','MCI'),'Kansas City');
assert(measurement('websocketMonitoringMinute','medping','median','Bunny').rankingEligible);
assert(measurement('websocketMonitoring','duration','median','Bunny').measurementContext.includes('Portland'));
{
  const ids=new Map(CURATED.map(c=>[c.id,c]));
  const avail=new Set(['Direct','Cloudflare','Bunny','Cloudflare-DurableObjects-Websocket-weur','Cloudflare-DurableObjects-Websocket-Free-weur']);
  const spec=curatedSpec(ids.get('ws-free-vs-paid'),avail,0,Date.parse('2026-12-01T00:00:00Z'));
  assert.deepEqual(spec.series[0].filters.location,['AMS']);assert.equal(spec.series[0].family,'websocketMonitoringMinute');
  const byLoc=curatedSpec(ids.get('ws-by-location'),avail,0,Date.parse('2026-12-01T00:00:00Z'));
  assert.equal(byLoc.series[0].groupBy,'location');assert.equal(byLoc.series[0].filters.location.length,6);assert.deepEqual(byLoc.series[0].filters.source,['Cloudflare']);
  for(const id of ['ws-hibernation','ws-free-vs-paid','ws-cdn-vs-direct','ws-by-location','ws-reliability']) assert.deepEqual(validateSpec(curatedSpec(ids.get(id),null,0,Date.parse('2026-12-01T00:00:00Z')),Date.parse('2026-12-01T00:00:00Z')).errors??[],[],id);
}
{
  // Drops are rare: whole days, and the average minute times the minutes in a day. validateSpec fills in 500 points, which must not win.
  const day=86400e3,to=Date.parse('2026-12-31T00:00:00Z'),spec=validateSpec(curatedSpec(CURATED.find(c=>c.id==='ws-reliability'),null,0,to),to).spec;
  assert.equal(spec.maxPoints,500);assert.deepEqual(Object.values(buildQuery(spec).variables).filter(v=>typeof v==='number'),[30]);
  assert(Object.values(buildQuery({...spec,from:new Date(to-day).toISOString()}).variables).includes(500),'Under three days keeps short points');
  const reply=async()=>new Response(JSON.stringify({data:{s0:{tier:'d1',intervalMinutes:1440,points:[5,6,7].map(d=>({time:new Date(to-d*day).toISOString(),source:'Bunny',avgPingslost:2/1440}))}}}));
  const bunny=(await runCompare(spec,'mock',reply)).series.find(s=>s.sourceId==='Bunny');
  assert.deepEqual(bunny.points.map(p=>Math.round(p.y*1e6)/1e6),[2,2,2],'Two lost pings a day');
  assert(!curatedMetrics().find(c=>c.id==='ws-reliability').metrics.some(m=>m.metric==='connectfailures'));
}
assert.equal(endingLabel('EndpointUnavailable'),'Endpoint unavailable');assert.equal(endingLabel('NewCode'),'New Code');
const endSpec={from:'2026-09-01T00:15:00Z',to:'2026-09-02T00:15:00Z',series:[{family:'websocketMonitoring',metric:'duration',op:'median',groupBy:'source',filters:{source:['Bunny'],closecode:['Empty']}}]};
const endingResult=await runEndings(endSpec,'mock',undefined,async(_url,init)=>{
 const req=JSON.parse(init.body);assert(req.query.includes('source closecode count'));assert.deepEqual(req.variables.closecode,['Empty']);
 return new Response(JSON.stringify({data:{result:{tier:'raw',intervalMinutes:30,points:[{source:'Bunny',closecode:'Empty',count:2},{source:'Bunny',closecode:'Empty',count:4}]}}}));
});
assert.equal(endingResult.rows[0].total,6);
const filteredEnd=await runEndings(endSpec,'mock','',async(_url,init)=>{
 const req=JSON.parse(init.body);assert(req.query.includes('websocketMonitoringSummary'));assert.deepEqual(req.variables.closecode,['Empty']);
 return new Response(JSON.stringify({data:{result:[{source:'Bunny',count:6,medianDuration:12345}]}}));
});
assert.equal(filteredEnd.summaries[0].medianDuration,12345);
assert.deepEqual(await runEndings(endSpec,'mock','NormalClosure',async()=>{throw new Error('Must not query outside filter');}),{summaries:[]});
await assert.rejects(runEndings(endSpec,'mock',undefined,async()=>new Response(JSON.stringify({errors:[{message:'failed'}]}))));
console.log('Connection endings categories, percentages, whole-window counts and filtered medians passed.');

const {pendingSourceIndex}=await import('../src/lib/compare/presentation.ts');
const colorSpec={series:[{family:'perf',groupBy:'jobName',filters:{jobName:['z','a','b']}}]};
assert.equal(pendingSourceIndex(colorSpec,'a'),0);assert.equal(pendingSourceIndex(colorSpec,'z'),2);
assert.equal(pendingSourceIndex({series:[{family:'websocketMonitoring',groupBy:'source',filters:{source:['Cloudflare-free','Bunny','Cloudflare']}}]},'Bunny'),0);
console.log('Independent-panel source color ordering passed.');

const {errorJobs,locationErrorSpec,locationErrorRows,locationLatencySpec,runLocationErrors}=await import('../src/lib/compare/locationErrors.ts');
const locSpec={from:'2026-09-01T00:15:00Z',to:'2026-09-08T00:15:00Z',series:[{family:'perfLocations',metric:'responseLatency',op:'median',filters:{jobName:['b','a'],locationName:['iad','ord']}}]};
assert.deepEqual(errorJobs(locSpec).map(j=>j.id),['b','a']);
assert.deepEqual(errorJobs({...locSpec,series:[{family:'ai'}]}),[]);
assert.deepEqual(locationErrorSpec(locSpec,'b').series[0].filters,{jobName:['b'],locationName:['iad','ord']});
assert.throws(()=>locationErrorSpec(locSpec,'other'));
assert.throws(()=>locationLatencySpec(locSpec,'b','lhr'));
const drill=locationLatencySpec(locSpec,'b','iad');assert.equal(drill.series[0].op,'median');assert.equal(drill.from,locSpec.from);assert.equal(drill.series[0].family,'perfLocations');
const sample={tier:'m30',intervalMinutes:720,points:[{locationName:'ord',time:'2026-09-01T00:00:00Z',countErrors:2},{locationName:'iad',time:'2026-09-08T00:00:00Z',countErrors:3}]};
const matrix=locationErrorRows(sample,locSpec.from,locSpec.to);assert.equal(matrix.rows[0].location,'iad');assert.equal(matrix.rows[0].total,3);assert.equal(matrix.rows[0].counts[0],0);assert.equal(matrix.rows[1].counts[0],2);
assert.equal(locationErrorRows({...sample,points:[]},locSpec.from,locSpec.to).rows.length,0);
assert.throws(()=>locationErrorRows({...sample,tier:'raw'},locSpec.from,locSpec.to));
await assert.rejects(runLocationErrors(locSpec,'b','mock',async()=>new Response(JSON.stringify({errors:[{message:'unsupported'}]}))));
await runLocationErrors(locSpec,'b','mock',async(_url,init)=>{const q=JSON.parse(init.body);assert(q.query.includes('locationName'));assert(!q.query.includes('errorHash'));return new Response(JSON.stringify({data:{s0:sample}}));});
console.log('Location error filters, rollups, counts, zeros and drilldown validation passed.');

const { PROPAGATION_COMPARISONS, PROPAGATION_JOBS } = await import('../src/lib/compare/propagation.ts');
const propagationPresets = (ids) => buildPresets({delayJobs:ids.map(internalJobName=>({internalJobName,jobName:internalJobName})),perfJobs:[],aiJobs:[],locationsByRegion:new Map()}).filter(p=>p.id.startsWith('propagation-'));
const crossProvider=propagationPresets(Object.keys(PROPAGATION_JOBS));
assert.equal(crossProvider.length,8);
// A change shown side by side on job pages can be charted side by side too
const { SAME_CHANGE } = await import('../src/data/sites.ts');
for(const {title,jobs} of SAME_CHANGE) assert(PROPAGATION_COMPARISONS.some(c=>jobs.every(j=>c.jobs.includes(j.job))),title);
for(const p of crossProvider) {
 assert(validateSpec(p.spec).ok,p.id);
 assert.equal(Date.parse(p.spec.to)-Date.parse(p.spec.from),7*86400000);
 const ids=p.spec.series[0].filters.jobName;
 const rows=ids.map((id,i)=>series(sourceLabel('workersDelay',id),[100+i,110+i,120+i,130+i,140+i],{sourceId:id,...measurement('workersDelay','runLength','median',id)}));
 assert.equal(highlights(computeFacts(rows,p.spec.from,p.spec.to))!==null,p.id!=='propagation-google-cloudflare',p.id);
 assert(buildQuery(p.spec).query.includes('medianRunLength'));
}
assert.equal(propagationPresets(['dns','dnsfree','waf','pagerule']).length,0);
assert.equal(propagationPresets(['googledns','googlearmor','googlelb']).length,0);
assert.equal(propagationPresets(['awsdns','dns']).length,1);
assert.equal(propagationPresets(['bunnypurge','fastlypurge']).length,1);
assert.equal(propagationPresets(['workerlogs','logpush']).length,0);
assert(!propagationPresets(['googledns','dns','waf']).some(p=>p.id==='propagation-blocking-rules'));
const propagationEntries=resolveDiscovery(crossProvider,[]);
const propagationOverview=crossProvider.find(p=>p.id==='propagation-google-cloudflare');
assert(propagationEntries.find(e=>e.preset.id===propagationOverview.id).curated);
for(const entry of propagationEntries) assert.equal(new URL(discoveryHref(entry,[...navigationPresets,...crossProvider],[]),'https://test').searchParams.get('view'),entry.preset.id);
assert.equal(sourceLabel('workersDelay','googlelb'),'Google Load Balancer · Redirect');
assert(measurement('workersDelay','runLength','median','googlearmor').measurementContext.includes('10 seconds'));
console.log('Google/Cloudflare propagation presets, matching operations, discovery, URLs and missing-provider checks passed.');
