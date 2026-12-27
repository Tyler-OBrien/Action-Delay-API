import { experiment, experimentLabel, sharedProbes } from './experiments';
import type { CompareSpec } from './spec';
export interface ExperimentComparison {
  id: string; topic: string; label: string; description: string; breakdown: string;
  sources: string[]; descriptive?: boolean; regional?: boolean;
}
const sets: ExperimentComparison[] = [];
function add(id: string, topic: string, label: string, description: string, sources: string[], breakdown = 'Experiments', extra: Partial<ExperimentComparison> = {}) {
  sets.push({id,topic,label,description,sources,breakdown,...extra});
}
add('featured-static-delivery','assets','Static file delivery','How do static assets and global KV/R2 reads compare? Cache behavior and delivery paths differ; this is a descriptive comparison.',[
  'cloudflare-pages-uncached-10kb','cloudflare-workerassets-uncached-10kb','bunny-ssdstorage-cached-10kb','bunny-highvolume-ssdstorage-cached-10kb',
  'fly-tigris-uncached-10kb','cloudflare-kv-cached-10kb','cloudflare-kv-uncached-10kb','cloudflare-r2-uncached-10kb',
],'Delivery paths',{descriptive:true});
add('featured-hosted-applications','applications','Hosted applications','How do code responses compare from nine shared US probes? Response bodies, runtimes and hosting placements differ; these are not equivalent-workload rankings.',[
  'aws-lambda-uncached-hello-world','googlecloud-run-uncached-hello-world','azure-containerapp-uncached-hello-world',
  'cloudflare-containers-uncached-hello-world','cloudflare-worker-uncached-10kb','cloudflare-python-worker-uncached-hello-world','vercel-functions-uncached-10kb',
],'Providers',{descriptive:true});
add('perf-variant-compute-functions-uncached-10kb','compute','Edge code response','How quickly does edge code return a nominal 10 kB response? Includes the HTTP request path; this is not a CPU benchmark.',[
  'cloudflare-worker-uncached-10kb','bunny-scripts-uncached-10kb','fastly-compute-uncached-10kb','vercel-functions-uncached-10kb',
],'Providers');
add('perf-edge-code-with-cloudfront','compute','Edge code response · with CloudFront Functions','The same edge code tests plus CloudFront Functions, which returns a few words instead of about 10 kB; values are descriptive.',[
  'cloudflare-worker-uncached-10kb','bunny-scripts-uncached-10kb','fastly-compute-uncached-10kb','vercel-functions-uncached-10kb','aws-cloudfront-functions-helloworld',
],'Providers',{descriptive:true});
add('perf-lambda-languages','applications','Lambda · .NET and Go','The same hello-world response from two functions of the same size, one in ASP.NET Core and one in Go.',[
  'aws-lambda-uncached-hello-world','aws-lambda-uncached-hello-world-go',
],'Languages');
add('perf-workers-languages','compute','Workers · JavaScript and Python','A hello-world response from each, on a fresh connection every time.',[
  'cloudflare-worker-uncached-hello-world-nokeepalive','cloudflare-python-worker-uncached-hello-world-nokeepalive',
],'Languages');
add('perf-workers-plans','compute','Workers by zone plan','The same script on Free, Pro, Business and Enterprise zones. The plan can change which data center answers; see Routing.',[
  'free-plan','pro-plan','business-plan'].map(p=>`cloudflare-worker-uncached-10kb-${p}`).concat('cloudflare-worker-uncached-10kb'),'Plans',{descriptive:true});
add('perf-us-applications','applications','Prewarmed applications from US probes','How quickly does an ASP.NET Core hello-world application respond from the same nine US probes? Hosting placement differs.',[
  'cloudflare-containers-uncached-hello-world','googlecloud-run-uncached-hello-world','aws-lambda-uncached-hello-world','azure-containerapp-uncached-hello-world',
],'Providers');
add('perf-static-delivery','assets','Static file delivery','Compare configured delivery paths for static files. Cache behavior and hosting architecture differ; values are descriptive.',[
  'cloudflare-pages-uncached-10kb','cloudflare-workerassets-uncached-10kb','cloudflare-workerassets-binding-uncached-10kb','bunny-ssdstorage-cached-10kb','bunny-highvolume-ssdstorage-cached-10kb','fly-tigris-uncached-10kb',
],'Delivery paths',{descriptive:true});
add('perf-static-cdns','assets','Cached file at each CDN','A small file from the cache of each CDN, over an open connection. Bunny\'s and Cloudflare\'s are 10 kB, the others under 100 bytes; values are descriptive.',[
  'googlecloud-cdn-cached-static','aws-cloudfront-cached-static','azure-frontdoor-cached-static','vercel-cached-static','fastly-cdn-cached-static','bunny-ssdstorage-cached-10kb','cloudflare-workerassets-uncached-10kb',
],'Providers',{descriptive:true});
add('perf-http3','assets','HTTP/2 and HTTP/3','The same small file over each, on a new connection every time. HTTP/3 needs one round trip less to connect. Compare the two of one CDN: the files differ between CDNs.',
  ['cloudflare-cdn','aws-cloudfront','googlecloud-cdn','fastly-compute'].flatMap(cdn=>[2,3].map(version=>`${cdn}-http${version}-nokeepalive`)),'Protocols',{descriptive:true});
for (const [id,label,description,sources] of [
  ['cloudflare','Cloudflare','A 10 kB static asset against a Worker that builds its answer.',['cloudflare-workerassets-uncached-10kb','cloudflare-worker-uncached-10kb']],
  ['bunny','Bunny','A 10 kB file from the CDN\'s cache against an Edge Script that builds its answer.',['bunny-ssdstorage-cached-10kb','bunny-scripts-uncached-10kb']],
  ['fastly','Fastly','A small file from the CDN\'s cache against a Compute program that returns about 10 kB.',['fastly-cdn-cached-static','fastly-compute-uncached-10kb']],
  ['vercel','Vercel','A small static file against an Edge Function that returns about 10 kB.',['vercel-cached-static','vercel-functions-uncached-10kb']],
] as const) add(`file-or-code-${id}`,'assets',`Cached file or edge code · ${label}`,`${description} Both from every probe location; values are descriptive.`,[...sources],'File or code',{descriptive:true});
add('cache-workers-native','caching','Workers: native response caching','Native response cache enabled versus no-store on the same script. Cache-enabled requests are not guaranteed hits; local payload is 10,240 bytes.',[
  'cloudflare-worker-cached-10kb','cloudflare-worker-uncached-behind-cdn-10kb',
],'Native response cache');
add('cache-bunny','caching','Bunny: CDN caching','Configured CDN caching versus cache bypass on the Standard network. Configuration does not establish the cache status of every response.',[
  'bunny-ssdstorage-cached-10kb','bunny-ssdstorage-uncached-10kb',
],'CDN caching');
add('cache-r2','caching','R2: with and without cache','The same 10 kB object read through a Worker, from Cloudflare\'s cache or straight from the bucket.',[
  'cloudflare-r2-cached-10kb','cloudflare-r2-uncached-10kb',
],'Caching',{descriptive:true});
for (const op of ['upload','download']) {
  for (const region of ['enam','wnam']) add(`perf-variant-object-storage-${op}-${region}-10kb`,'storage',`S3 ${op} · ${region.toUpperCase()}`,
    `10,000-byte ${op}s using the S3 API, or the Blob API at Azure. Filtered to common configured probe locations; backend placements differ.`,
    region === 'enam' ? [`cloudflare-r2-enam-${op}-10kb`,`aws-storage-enam-${op}-10kb`,`googlecloud-storage-enam-${op}-10kb`,`azure-storage-enam-${op}-10kb`,`fastly-storage-enam-${op}-10kb`,`xenyth-os-iad-${op}-10kb`] : [`cloudflare-r2-wnam-${op}-10kb`,`backblaze-b2-wnam-${op}-10kb`], 'Providers');
  add(`perf-variant-object-storage-${op}-eeur-10kb`,'storage',`S3 ${op} · Europe`,'10,000-byte transfers using the S3 API, from the three probe locations both share. R2 in Eastern Europe, Bunny Storage in Frankfurt.',
    [`cloudflare-r2-eeur-${op}-10kb`,`bunny-ssdstorage-s3${op}-10kb`],'Providers',{descriptive:true});
  add(`perf-region-r2-${op}`,'storage',`R2 S3 ${op} by configured region`,'Each configured bucket is tested from its own regional probe cohort. Differences combine probe geography and backend placement.',
    ['enam','wnam','weur','eeur','apac','oc'].map(r=>`cloudflare-r2-${r}-${op}-10kb`),'Regions',{regional:true,descriptive:true});
  add(`perf-payload-r2-${op}`,'storage',`R2 S3 ${op} by payload size`,'100 B, 10,000 B and 1,000,000 B objects from the same western European probes. Payload sizes differ; values are descriptive.',
    ['100b','10kb','1mb'].map(s=>`cloudflare-r2-weur-${op}-${s}`),'Payload sizes',{descriptive:true});
}
for (const region of ['enam','eeur']) add(`r2-access-${region}`,'storage',`R2 upload access method · ${region.toUpperCase()}`,'10,000-byte uploads via S3 and Worker binding from common configured probes. Includes their different request paths.',
  [`cloudflare-r2-${region}-upload-10kb`,`cloudflare-r2-${region}-upload-worker-10kb`],'Access method');
add('bunny-upload-access','storage','Bunny upload access method','HTTP storage API versus S3 uploads to the Frankfurt primary from FRA, MXP, VIE and LHR.',[
  'bunny-ssdstorage-upload-10kb','bunny-ssdstorage-s3upload-10kb',
],'Access method');
add('perf-payload-kv-read','kv','KV reads by payload size','100 B, 10,000 B and 1,000,000 B values with a 60-second cache TTL. Short TTL does not guarantee a cache miss.',
  ['100b','10kb','1mb'].map(s=>`cloudflare-kv-uncached-${s}`),'Payload sizes',{descriptive:true});
add('perf-payload-kv-write','kv','KV writes by payload size','100 B, 10,000 B and 1,000,000 B values from the same probes. Each time is until KV answers the write, not until other locations can read it.',
  ['100b','10kb','1mb'].map(s=>`cloudflare-kv-upload-${s}`),'Payload sizes',{descriptive:true});
add('perf-kv-providers-read','kv','KV reads · Cloudflare and Fastly','10,000-byte values read through each provider\'s edge code. Caching differs; values are descriptive.',[
  'cloudflare-kv-cached-10kb','fastly-kv-cached-10kb',
],'Providers',{descriptive:true});
add('perf-do-storage','kv','Durable Object storage writes','SQLite-backed versus KV-backed storage writes, including transactions, storage sync, and the Worker-to-object path. Uses their common 15 probes.',[
  'cloudflare-durableobjects-sqlite-upload-10kb','cloudflare-durableobjects-kv-upload-10kb',
],'Storage backends');
add('perf-region-d1','sql','D1 queries by configured region','Each database uses its own regional probe cohort. Backend geography and probe geography change together.',
  ['enam','wnam','weur','eeur','apac','oc'].map(r=>`cloudflare-d1-${r}-worker`),'Regions',{regional:true,descriptive:true});
add('perf-d1-replicas','sql','D1 replica query preparation','Compare database prewarming with connection-only prewarming, restricted to the same six probes. This does not guarantee cold database requests.',[
  'cloudflare-d1-read-replicas','cloudflare-d1-read-replicas-coldstart',
],'Query preparation',{descriptive:true});
add('perf-database-global','sql','Databases from everywhere','D1 with copies near visitors against Cloud SQL in one region, from every probe location. Queries and programs differ; values are descriptive.',[
  'cloudflare-d1-read-replicas','googlecloud-sql-uncached-hello-world',
],'Providers',{descriptive:true});
for (const [suffix,title] of [['worker','Reads'],['worker-storageselect','Expensive queries'],['upload-worker-10kb','Writes']]) add(`perf-database-${suffix}`,'sql',suffix === 'worker' ? 'SQL databases in US East' : `D1 and Turso · ${title}`,
  'Eastern US database experiments from common probes. Query/result and warmup equivalence are unverified; no automatic ranking.',[
    `cloudflare-d1-enam-${suffix}`,`turso-db-enam-${suffix}`,...(suffix === 'worker' ? ['bunny-database-enam-script','aws-dsql-enam-lambda'] : []),
  ],title,{descriptive:true});
add('perf-nosql','sql','DynamoDB and Cosmos DB','One small item read through a function or app next to the database, from the same six probes. Consistency differs; values are descriptive.',[
  'aws-dynamodb-enam-lambda','azure-cosmosdb-enam-containerapp',
],'Providers',{descriptive:true});
export const EXPERIMENT_COMPARISONS = sets;
export function experimentSpec(c: ExperimentComparison, available: Set<string> | null, now = Date.now()): CompareSpec | null {
  const ids = c.sources.filter(id=>experiment(id) && (!available || available.has(id)));
  if (ids.length < 2) return null;
  const probes = sharedProbes(ids);
  if (!c.regional && probes?.length === 0) return null;
  return {title:c.label,from:new Date(now-7*86400000).toISOString(),to:new Date(now).toISOString(),series: c.regional
    ? ids.map(id=>({family:'perfLocations',metric:'responseLatency',op:'median',label:experimentLabel(experiment(id)!),filters:{jobName:[id],locationName:experiment(id)!.probes!.map(p=>p.toUpperCase())}}))
    : [{family:'perfLocations',metric:'responseLatency',op:'median',groupBy:'jobName',filters:{jobName:ids,...(probes ? {locationName:probes.map(p=>p.toUpperCase())} : {})}}],
  };
}
