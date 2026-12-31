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
add('featured-static-delivery','assets','Static files, KV and R2','The same 10 kB as a static file, a KV value and an R2 object. What is cached, and where, differs between them.',[
  'cloudflare-pages-uncached-10kb','cloudflare-workerassets-uncached-10kb','bunny-ssdstorage-cached-10kb','bunny-highvolume-ssdstorage-cached-10kb',
  'fly-tigris-uncached-10kb','cloudflare-kv-cached-10kb','cloudflare-kv-uncached-10kb','cloudflare-r2-uncached-10kb',
],'Delivery paths',{descriptive:true});
add('featured-hosted-applications','applications','Hosted applications','A short answer from your code, on containers, functions and edge code, measured from the same nine US locations. The languages, answers and data centers differ.',[
  'aws-lambda-uncached-hello-world','aws-lambda-uncached-hello-world-go','googlecloud-run-uncached-hello-world','azure-containerapp-uncached-hello-world','neon-functions-uncached-hello-world',
  'cloudflare-containers-uncached-hello-world','cloudflare-worker-uncached-10kb','cloudflare-python-worker-uncached-hello-world','vercel-functions-uncached-10kb',
  'fastly-compute-uncached-10kb','bunny-scripts-uncached-10kb','aws-cloudfront-functions-helloworld',
],'Providers',{descriptive:true});
add('perf-variant-compute-functions-uncached-10kb','compute','Edge code response','How long edge code takes to answer with about 10 kB, network included. It does no heavy work, so this says little about CPU speed.',[
  'cloudflare-worker-uncached-10kb','bunny-scripts-uncached-10kb','fastly-compute-uncached-10kb','vercel-functions-uncached-10kb',
],'Providers');
add('perf-edge-code-with-cloudfront','compute','Edge code response · with CloudFront Functions','The same tests plus CloudFront Functions, which returns a few words instead of about 10 kB.',[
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
add('perf-workers-new-ips','compute','Workers on new IP addresses','The same script on two Free zones, one of them on the new IP addresses Cloudflare is moving to.',[
  'cloudflare-worker-uncached-10kb-free-plan-newips','cloudflare-worker-uncached-10kb-free-plan',
],'IP addresses',{descriptive:true});
add('perf-workers-argo','compute','Workers with and without Argo','The same script on two Free zones, one of them with Argo Smart Routing. It answers at the edge, so there is no origin for Argo to find a faster way to.',[
  'cloudflare-worker-uncached-10kb-argo','cloudflare-worker-uncached-10kb-free-plan',
],'Argo',{descriptive:true});
add('perf-workers-spectrum','compute','Workers with and without Spectrum','The same script on Enterprise zones, once reached through Spectrum, which passes on the connection before the Worker answers.',[
  'cloudflare-worker-uncached-10kb-spectrum','cloudflare-worker-uncached-10kb',
],'Spectrum',{descriptive:true});
add('perf-us-applications','applications','ASP.NET Core on four platforms','The same small ASP.NET Core app at each, already running, measured from the same nine US locations. The data centers differ.',[
  'cloudflare-containers-uncached-hello-world','googlecloud-run-uncached-hello-world','aws-lambda-uncached-hello-world','azure-containerapp-uncached-hello-world',
],'Providers');
add('perf-static-delivery','assets','Static file delivery','A 10 kB static file from each service. How they store and cache it differs.',[
  'cloudflare-pages-uncached-10kb','cloudflare-workerassets-uncached-10kb','cloudflare-workerassets-binding-uncached-10kb','bunny-ssdstorage-cached-10kb','bunny-highvolume-ssdstorage-cached-10kb','fly-tigris-uncached-10kb',
],'Delivery paths',{descriptive:true});
add('perf-static-cdns','assets','Cached file at each CDN','A small file from the cache of each CDN, over an open connection, measured from every location. Bunny\'s and Cloudflare\'s are 10 kB, the others 100 bytes or less.',[
  'googlecloud-cdn-cached-static','aws-cloudfront-cached-static','azure-frontdoor-cached-static','vercel-cached-static','fastly-cdn-cached-static','railway-cdn-cached-static','bunny-ssdstorage-cached-10kb','cloudflare-workerassets-uncached-10kb',
],'Providers',{descriptive:true});
add('perf-http3','assets','HTTP/2 and HTTP/3','The same small file over each, on a new connection every time. HTTP/3 needs one round trip less to connect. Compare the two of one CDN: the files differ between CDNs.',
  ['cloudflare-cdn','aws-cloudfront','googlecloud-cdn','fastly-compute'].flatMap(cdn=>[2,3].map(version=>`${cdn}-http${version}-nokeepalive`)),'Protocols',{descriptive:true});
for (const [id,label,description,sources] of [
  ['cloudflare','Cloudflare','A 10 kB static asset against a Worker that builds its answer.',['cloudflare-workerassets-uncached-10kb','cloudflare-worker-uncached-10kb']],
  ['bunny','Bunny','A 10 kB file from the CDN\'s cache against an Edge Script that builds its answer.',['bunny-ssdstorage-cached-10kb','bunny-scripts-uncached-10kb']],
  ['fastly','Fastly','A small file from the CDN\'s cache against a Compute program that returns about 10 kB.',['fastly-cdn-cached-static','fastly-compute-uncached-10kb']],
  ['vercel','Vercel','A small static file against an Edge Function that returns about 10 kB.',['vercel-cached-static','vercel-functions-uncached-10kb']],
] as const) add(`file-or-code-${id}`,'assets',`Cached file or edge code · ${label}`,`${description} Both from every location.`,[...sources],'File or code',{descriptive:true});
add('cache-workers-native','caching','Workers: cache on and off','The same Worker with its response cache on and off (no-store). With the cache on, a request can still miss it.',[
  'cloudflare-worker-cached-10kb','cloudflare-worker-uncached-behind-cdn-10kb',
],'Caching');
add('cache-workers-new-connection','caching','Workers: cache on and off, new connection','A hello-world response with the cache on and off, on a fresh connection every time.',[
  'cloudflare-worker-cached-hello-world-nokeepalive','cloudflare-worker-uncached-hello-world-nokeepalive',
],'Caching');
add('cache-bunny','caching','Bunny: CDN caching','The same 10 kB file with the CDN\'s cache on and off. With the cache on, a request can still miss it.',[
  'bunny-ssdstorage-cached-10kb','bunny-ssdstorage-uncached-10kb',
],'Caching');
add('cache-r2','caching','R2: with and without cache','The same 10 kB object read through a Worker, from Cloudflare\'s cache or straight from the bucket.',[
  'cloudflare-r2-cached-10kb','cloudflare-r2-uncached-10kb',
],'Caching',{descriptive:true});
for (const op of ['download','upload']) {
  for (const region of ['enam','wnam']) add(`perf-variant-object-storage-${op}-${region}-10kb`,'storage',`Object storage ${op}s · ${region === 'enam' ? 'US East' : 'US West'}`,
    `10 kB ${op}s with the S3 API${region === 'enam' ? ' (at Azure, the Blob API)' : ''}, from the nearby locations they share.`,
    region === 'enam' ? [`cloudflare-r2-enam-${op}-10kb`,`aws-storage-enam-${op}-10kb`,`googlecloud-storage-enam-${op}-10kb`,`azure-storage-enam-${op}-10kb`,`backblaze-b2-enam-${op}-10kb`,`fly-tigris-enam-${op}-10kb`,`bunny-storage-enam-${op}-10kb`,`neon-storage-enam-${op}-10kb`,`fastly-storage-enam-${op}-10kb`,`xenyth-os-iad-${op}-10kb`] : [`cloudflare-r2-wnam-${op}-10kb`,`backblaze-b2-wnam-${op}-10kb`], 'Providers');
  add(`perf-variant-object-storage-${op}-eeur-10kb`,'storage',`Object storage ${op}s · Europe`,`10 kB ${op}s with the S3 API, from the three locations they share. R2 is in Eastern Europe, Bunny Storage in Frankfurt.`,
    [`cloudflare-r2-eeur-${op}-10kb`,`bunny-ssdstorage-s3${op}-10kb`],'Providers',{descriptive:true});
  // The older Tigris bucket has no fixed place and is measured from five places around the world. The one in US East is above.
  for (const [place,where,only,others] of [
    ['sjc','San Jose','San Jose',['cloudflare-r2-wnam','backblaze-b2-wnam']],
    ['apac','Singapore and Tokyo','Singapore and Tokyo',['cloudflare-r2-apac']],
    ['ams','Amsterdam','Amsterdam',['cloudflare-r2-weur']],
  ] as const) add(`perf-object-storage-${op}-${place}-10kb`,'storage',`Object storage ${op}s · ${where}, with Tigris`,`10 kB ${op}s with the S3 API, only from ${only}, where Tigris and the nearby buckets are both measured.`,
    [`fly-tigris-${op}-10kb`,...others.map(o=>`${o}-${op}-10kb`)],'Providers');
  add(`perf-region-r2-${op}`,'storage',`R2 ${op}s by region`,'A bucket in each region, measured from locations nearby. So these are different buckets and different locations.',
    ['enam','wnam','weur','eeur','apac','oc'].map(r=>`cloudflare-r2-${r}-${op}-10kb`),'Regions',{regional:true,descriptive:true});
  add(`perf-payload-r2-${op}`,'storage',`R2 ${op}s by size`,'100 bytes, 10 kB and 1 MB, from the same locations in Western Europe.',
    ['100b','10kb','1mb'].map(s=>`cloudflare-r2-weur-${op}-${s}`),'Payload sizes',{descriptive:true});
}
add('r2-fresh-object','storage','R2 reads: just uploaded or not · US East','The same 10 kB read through a Worker, once of an object uploaded a moment before and once of one that has been there for long.',[
  'cloudflare-r2-uploadanddownload-enam-worker-10kb','cloudflare-r2-uncached-10kb',
],'Age of the object',{descriptive:true});
for (const region of ['enam','eeur']) add(`r2-access-${region}`,'storage',`R2 uploads: S3 API or Worker · ${region === 'enam' ? 'US East' : 'Eastern Europe'}`,'The same 10 kB upload through the S3 API and through a Worker, from the same locations.',
  [`cloudflare-r2-${region}-upload-10kb`,`cloudflare-r2-${region}-upload-worker-10kb`],'Access method');
add('bunny-upload-access','storage','Bunny uploads: own API or S3','The same 10 kB upload to Frankfurt with Bunny\'s own storage API and with S3, from FRA, MXP, VIE and LHR.',[
  'bunny-ssdstorage-upload-10kb','bunny-ssdstorage-s3upload-10kb',
],'Access method');
add('perf-payload-kv-read','kv','KV reads by size','100 bytes, 10 kB and 1 MB, kept in the cache for 60 seconds, so some of these reads still come from it.',
  ['100b','10kb','1mb'].map(s=>`cloudflare-kv-uncached-${s}`),'Payload sizes',{descriptive:true});
add('perf-payload-kv-write','kv','KV writes by size','100 bytes, 10 kB and 1 MB, from the same locations. The time is until KV answers the write, not until other locations can read it.',
  ['100b','10kb','1mb'].map(s=>`cloudflare-kv-upload-${s}`),'Payload sizes',{descriptive:true});
add('perf-kv-providers-read','kv','KV reads · Cloudflare and Fastly','10 kB values read through each provider\'s edge code. How they cache them differs.',[
  'cloudflare-kv-cached-10kb','fastly-kv-cached-10kb',
],'Providers',{descriptive:true});
add('perf-do-storage','kv','Durable Object storage writes','The same write to an object that stores with SQLite and to one that stores with KV, from the same 15 locations. Includes the way from the Worker to the object.',[
  'cloudflare-durableobjects-sqlite-upload-10kb','cloudflare-durableobjects-kv-upload-10kb',
],'Storage backends');
add('perf-do-response','kv','Worker or Durable Object','A 10 kB answer from a Worker against one from a new Durable Object behind it, from every location. The difference is the way to the object and starting it.',[
  'cloudflare-worker-uncached-10kb','cloudflare-durableobjects-uncached-10kb',
],'Products',{descriptive:true});
add('perf-secrets-store','kv','Secrets Store and KV','A Worker reads a small secret, or a KV value of 100 bytes that is cached for 60 seconds, from every location.',[
  'cloudflare-secretsstore-binding-hello-world','cloudflare-kv-uncached-100b',
],'Products',{descriptive:true});
add('perf-cloudflare-writes','kv','Writing 10 kB on Cloudflare','A Worker writes 10 kB to each, from Ashburn and Chicago, the two locations these tests share. The time is until the write is answered; with KV, other locations can read the value only later.',[
  'cloudflare-d1-enam-upload-worker-10kb','cloudflare-durableobjects-sqlite-upload-10kb','cloudflare-kv-upload-10kb','cloudflare-r2-enam-upload-worker-10kb',
],'Products',{descriptive:true});
add('perf-databases-enam','sql','Every database · US East','A small read from each database in the eastern US, from the same six locations. The queries differ, and so does what runs them: Workers, an Edge Script, functions or an app next to the database.',[
  'cloudflare-d1-enam-worker','turso-db-enam-worker','bunny-database-enam-script','aws-dsql-enam-lambda','aws-dynamodb-enam-lambda','azure-cosmosdb-enam-containerapp',
],'Providers',{descriptive:true});
add('perf-region-d1','sql','D1 queries by region','A database in each region, measured from locations nearby. So these are different databases and different locations.',
  ['enam','wnam','weur','eeur','apac','oc'].map(r=>`cloudflare-d1-${r}-worker`),'Regions',{regional:true,descriptive:true});
add('perf-d1-replicas','sql','D1 replicas: warmed up or not','The same query to D1 with read replicas, with and without another query just before, from the same six locations. Without one, the database can still be awake.',[
  'cloudflare-d1-read-replicas','cloudflare-d1-read-replicas-coldstart',
],'Query preparation',{descriptive:true});
add('perf-database-global','sql','Databases from everywhere','D1 with copies near visitors against Cloud SQL in one region, from every location. The queries and programs differ.',[
  'cloudflare-d1-read-replicas','googlecloud-sql-uncached-hello-world',
],'Providers',{descriptive:true});
for (const [suffix,title] of [['worker','Reads'],['worker-storageselect','Expensive queries'],['upload-worker-10kb','Writes']]) add(`perf-database-${suffix}`,'sql',suffix === 'worker' ? 'SQL reads · US East' : `D1 and Turso · ${title} · US East`,
  suffix === 'worker' ? 'One small query to a database in the eastern US, from the same nearby locations. The queries aren\'t identical.' : 'The same kind of query to a database in the eastern US, from the same nearby locations.',[
    `cloudflare-d1-enam-${suffix}`,`turso-db-enam-${suffix}`,...(suffix === 'worker' ? ['bunny-database-enam-script','aws-dsql-enam-lambda'] : []),
  ],title,{descriptive:true});
add('perf-nosql','sql','DynamoDB and Cosmos DB','One small item read through a function or app next to the database, from the same six locations. DynamoDB reads with strong consistency, Cosmos DB with its default.',[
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
