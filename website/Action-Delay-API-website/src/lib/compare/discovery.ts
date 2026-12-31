import { DELAY_CATEGORIES } from '../../data/jobCategories';
import { buildPresets, type Preset } from './presets';
import { PROPAGATION_JOBS } from './propagation';
import { TOPICS } from './stories';
import type { Op } from './catalog';
import { sourceLabel } from './labels';
import { serializeView } from './urlState';
export type MetricChoices = {id:string;metrics:{metric:string;op:Op;label?:string}[]}[];
export interface DiscoveryEntry {key:string; preset:Preset; group:string; title:string; description:string; metric:string; curated:boolean; sources:string[]; searchText:string}
export const DISCOVERY_STARTS = [
  {id:'propagation-google-cloudflare',title:'Google vs Cloudflare propagation',description:'DNS updates, blocking rules, purges and redirects at both.'},
  {id:'propagation-edge-code',title:'Edge code deploys',description:'How long until new code runs everywhere on Workers, Edge Scripting and CloudFront Functions.'},
  {id:'perf-region-r2-upload',title:'R2 uploads by region',description:'A bucket in each region, measured from locations nearby.'},
  {id:'r2-access-enam',title:'R2 uploads: S3 API or Worker · US East',description:'The same 10 kB upload through the S3 API and through a Worker.'},
  {id:'perf-d1-replicas',title:'D1 replicas: warmed up or not',description:'The same query with and without another one just before.'},
  {id:'perf-do-storage',title:'Durable Object storage writes',description:'SQLite and KV storage, from the same locations.'},
  {id:'perf-variant-compute-functions-uncached-10kb',title:'Edge code response',description:'About 10 kB from Workers, Bunny Edge Scripting, Fastly Compute and Vercel.'},
  {id:'perf-static-cdns',title:'Cached file at each CDN',description:'A small file from the cache of each provider\'s CDN.'},
  {id:'cache-workers-native',title:'Workers: cache on and off',description:'The same Worker with its response cache on and off.'},
  {id:'perf-us-applications',title:'ASP.NET Core on four platforms',description:'The same small app on Cloudflare Containers, Cloud Run, Lambda and Azure.'},
  {id:'yabs-ci-runners',metric:'geekbenchsingle',title:'CI single-core scores',description:'Geekbench 6, one core.'},
  {id:'yabs-ci-runners',metric:'geekbenchmulti',title:'CI multi-core scores',description:'Geekbench 6, all cores.'},
  {id:'yabs-ci-runners',metric:'speedrw',title:'CI disk throughput',description:'4 KiB random reads and writes.'},
  {id:'delay-dns',title:'DNS Free versus Paid',description:'How long a DNS change takes on each plan.'},
  {id:'region-worker',title:'Worker deployment by region',description:'How long until new code runs in each region.'},
];
/** Ready-made comparisons under their topic, in the order of TOPICS. How long changes take is left out: that list is on the Delay page. */
export const byTopic=(entries:DiscoveryEntry[])=>TOPICS.filter(t=>t.id!=='propagation')
  .map(t=>({name:t.label,entries:entries.filter(e=>e.preset.topic===t.id)})).filter(g=>g.entries.length);
/** The comparisons of how long changes take. From our own lists of jobs, so the Delay page needs no request for them; `probe:compare` checks that each one exists. */
export function delayComparisons() {
  const names=new Set([...Object.keys(PROPAGATION_JOBS),...DELAY_CATEGORIES.flatMap(c=>c.items.map(i=>i.jobName))]);
  // Only the ids and texts are used, so which locations a region has makes no difference.
  const presets=buildPresets({delayJobs:[...names].map(id=>({internalJobName:id,jobName:id})),perfJobs:[],aiJobs:[],locationsByRegion:new Map([['NA',['IAD']],['EU',['FRA']]])});
  return resolveDiscovery(presets,[]).map(e=>({id:e.preset.id,title:e.title,description:e.description,searchText:e.searchText,href:`/perf/?view=${e.preset.id}`}));
}
export const discoveryKey=(id:string,metric:string)=>`${id}:${metric}`;
export function resolveDiscovery(presets:Preset[],choices:MetricChoices):DiscoveryEntry[] {
  const entries=new Map<string,DiscoveryEntry>();
  const add=(p:Preset,metric:string,title:string,description:string,curated:boolean)=>{
    const choice=choices.find(c=>c.id===p.id)?.metrics.find(m=>m.metric===metric);
    if(metric!==p.spec.series[0]?.metric && !choice) return;
    const spec=choice ? {...p.spec,series:p.spec.series.map(s=>({...s,metric:choice.metric,op:choice.op}))} : p.spec;
    const key=discoveryKey(p.id,metric);
    if(entries.has(key)) return;
    const sources=[...new Set(spec.series.flatMap(s=>s.filters?.jobName??s.filters?.source??[]))];
    const names=spec.series.flatMap(s=>(s.filters?.jobName??s.filters?.source??[]).map(id=>sourceLabel(s.family,id)));
    const group=TOPICS.find(t=>t.id===p.topic)?.label ?? '';
    entries.set(key,{key,preset:{...p,spec},group,title,description,metric,curated,sources,searchText:[title,description,p.label,p.description,p.topic,p.breakdown,group,...sources,...names].join(' ').toLowerCase()});
  };
  for(const start of DISCOVERY_STARTS) {
    const p=presets.find(p=>p.id===start.id);if(p) add(p,start.metric??p.spec.series[0].metric,start.title,start.description,true);
  }
  for(const p of presets) add(p,p.spec.series[0].metric,p.label,p.description,false);
  return [...entries.values()];
}
export function discoveryHref(entry:DiscoveryEntry,presets:Preset[],choices:MetricChoices) {
  const spec=entry.preset.spec;
  const params=serializeView({spec,presetId:entry.preset.id,title:entry.preset.label,hours:(Date.parse(spec.to)-Date.parse(spec.from))/3600000,history:false},presets,choices);
  return `/perf/${params.size?'?'+params:''}`;
}
