export const compareFixture = `
import { h, render } from 'preact';
import CompareExplorer from './src/components/graph/CompareExplorer.jsx';
import { buildPresets, buildCuratedPresets, curatedMetrics } from './src/lib/compare/presets.ts';
import { FAMILIES, LIMITS } from './src/lib/compare/catalog.ts';
import { computeFacts } from './src/lib/compare/facts.ts';
import { sourceLabel } from './src/lib/compare/labels.ts';
import { measurement } from './src/lib/compare/measurement.ts';
import { EXPERIMENTS } from './src/lib/compare/experiments.ts';
const names = [...EXPERIMENTS.keys()];
const presets = [...buildPresets({delayJobs:['worker','wfp','cron','workerlogs','dns','dnsfree'].map(internalJobName=>({internalJobName,jobName:internalJobName})),perfJobs:names.map(internalJobName=>({internalJobName,jobName:internalJobName})),aiJobs:[],locationsByRegion:new Map()}), ...buildCuratedPresets(new Map())];
window.calls=[]; window.specs=[];
const scenario=window.fixtureScenario;
const empty=scenario==='empty'||scenario==='websocket-empty';

window.fetch=async (url,options) => {
 window.calls.push(url);
 if(scenario==='loading') await new Promise(resolve=>setTimeout(resolve,1200));
 if(scenario==='failure' && url==='/api/compare') return {ok:false,json:async()=>({error:'Comparison could not be loaded.'})};
 if(url.endsWith('narrate')) return {ok:true,json:async()=>({text:'An optional explanation.'})};
 const {spec,code,job,location}=JSON.parse(options.body);
 if(url.endsWith('/endings')) {
  if(window.failEndings||scenario==='secondary-failure') return {ok:false};
  if(window.holdEndings) await new Promise(resolve=>window.releaseEndings=resolve);
  if(code!==undefined) return {ok:true,json:async()=>({summaries:[{sourceId:'Bunny',count:2,medianDuration:3600000}]})};
  if(scenario==='endings-extra') return {ok:true,json:async()=>({categories:[{code:'NormalClosure',label:'Normal closure',rawCodes:['NormalClosure']},{code:'NewCloseCode',label:'New Close Code',rawCodes:['NewCloseCode']}],rows:[{sourceId:'Bunny',label:'Bunny',total:4,cells:[{code:'NormalClosure',count:2,percent:50},{code:'NewCloseCode',count:2,percent:50}]}]})};
  return {ok:true,json:async()=>({categories:[{code:'NormalClosure',label:'Normal closure',rawCodes:['NormalClosure']}],rows:[{sourceId:'Bunny',label:'Bunny',total:empty?0:2,cells:[{code:'NormalClosure',count:empty?0:2,percent:empty?null:100}]}]})};
 }

 if(url.endsWith('/errors') && window.failErrorQuery) return {ok:false,json:async()=>({error:'Location error data is not available yet.'})};
 if(url.endsWith('/errors') && window.holdErrorQuery) await new Promise(resolve=>window.releaseErrorQuery=resolve);
 if(url.endsWith('/errors')) {
  if(location!==undefined) return {ok:true,json:async()=>({series:[{key:location,sourceId:location,label:location,unit:'ms',points:[{x:Date.parse(spec.from),y:12},{x:Date.parse(spec.to),y:14}]}]})};
  return {ok:true,json:async()=>({tier:'m30',intervalMinutes:30,times:[Date.parse(spec.from),Date.parse(spec.from)+1800000],rows:empty?[]:[{location:'iad',total:3,counts:[1,2]},{location:'ord',total:1,counts:[0,1]}]})};
 }

 window.specs.push(spec);
 const series=spec.series.flatMap(s=>(s.filters?.jobName??s.filters?.source??['unknown']).map((sourceId,i)=>({key:sourceId,sourceId,label:sourceLabel(s.family,sourceId)+(scenario==='long'?' · Extended provider label for wrapping and mobile layout':''),unit:FAMILIES.find(f=>f.id===s.family)?.metrics.find(m=>m.id===s.metric)?.unit??'ms',direction:FAMILIES.find(f=>f.id===s.family)?.metrics.find(m=>m.id===s.metric)?.direction??'lower',...measurement(s.family,s.metric,s.op,sourceId),intervalMinutes:1440,tier:'raw',points:(empty?[]:sourceId==='blacksmith' ? [1,2,3] : [1,2,3,4,5,6]).map((n)=>({x:Date.parse(spec.from)+n*(Date.parse(spec.to)-Date.parse(spec.from))/8,y:1610+i*100+n,reports:2}))})));
 const lifetime=spec.series[0].metric==='duration';
 return {ok:true,json:async()=>({series,facts:computeFacts(series,spec.from,spec.to),intervalMinutes:1440,tiers:['raw'],warnings:[],...(lifetime?{lifetimeSummary:series.map(s=>({sourceId:s.sourceId,label:s.label,medianDuration:12420000,p10Duration:3600000,p90Duration:86400000,maxDuration:241500000,dropsPerDay:2.1,days:[0,0,12,0,0.6,2.4,5].map((drops,d)=>({x:Date.UTC(2026,7,1+d),drops})),count:empty?0:2,lastReportedAt:spec.to})),directDrops:4,lifetimeSummaryUnavailable:false}:{})})};
};
render(h(CompareExplorer,{presets,families:FAMILIES,jobsByType:{delay:['worker','cron'],perf:names},regions:[],curated:curatedMetrics(),limits:LIMITS}),document.getElementById('root'));
`;
