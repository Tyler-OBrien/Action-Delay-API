// Read-only REST contract smoke test for legacy charts. No ingestion or proxy changes.
import assert from 'node:assert/strict';
const base=process.env.SITE_API_URL??'https://delay.cloudflare.chaika.me';
const end=new Date(),start=new Date(end.getTime()-86400000);
const queries=[
 ['delay','v2/jobs/dns/analytics','MedianRunLength'],
 ['performance','v2/jobs/cloudflare-worker-uncached-10kb/analytics','MedianApiResponseLatency'],
 ['regional','v2/jobs/dns/locations/region/NA/analytics','MedianRunLength'],
 ['errors','v2/jobs/dns/erroranalytics','AvgRunLength'],
 ['routing history','v2/jobs/cloudflare-worker-uncached-10kb/locations/iad/coloanalytics',null],
];
for(const [name,endpoint,metric] of queries) {
 const url=new URL(endpoint,base+'/');url.searchParams.set('StartDateTime',start.toISOString());url.searchParams.set('EndDateTime',end.toISOString());
 if(metric)url.searchParams.set('Metrics',metric);else url.searchParams.set('MaxPoints','200');
 const response=await fetch(url,{signal:AbortSignal.timeout(30000)});assert(response.ok,`${name}: HTTP ${response.status}`);
 const json=await response.json();assert(Array.isArray(json.data?.points),`${name}: expected points array`);
 console.log(`${name}: ${json.data.points.length} reported periods`);
}
