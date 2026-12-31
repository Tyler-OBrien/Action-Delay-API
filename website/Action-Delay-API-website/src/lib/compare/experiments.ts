/** Public experiment metadata, audited against the supplied PerfConfig and local
 * collectors/scripts. Never copy endpoints, headers or credentials here.
 * Configured placement is not a measurement of actual backend location. */
export interface Experiment {
  id: string; provider: string; service: string; topic: string; operation: string;
  variant?: string; payloadBytes?: number; payloadNote?: string; access: string; cache: string;
  probes: string[] | null; backend: string; warmup: string; connection: string;
  requestsPerProbe: number; network: string; plan?: string; routing?: boolean; note?: string;
  /** Explicitly audited workload match; absent means descriptive only. */
  match?: string;
}
export const PROBES: Record<string, string[]> = {
  enam: ['atl','mia','ewr','dtw','ord','iad'], wnam: ['sjc','sea','dfw','slc','las','pdx'],
  weur: ['cdg','lis','lhr','mad','mrs','man','ams'], eeur: ['mxp','vie','fra','arn','waw','txl'],
  apac: ['sin','nrt','hkg','kix','tpe','icn'], oc: ['syd','akl','mel'],
  bunny: ['fra','mxp','vie','lhr'], tigris: ['ams','iad','nrt','sin','sjc'],
  kv: ['iad','gru','hkg','jnb','lhr','mad','nrt','ord','sin','sjc','syd'],
  fastlykv: ['gru','lhr','nrt','ord','sin','syd','fra'],
  objects: ['iad','ewr','jnb','ams','kix','lis','cdg','hkg','lhr','mad','nrt','ord','sin','sjc','syd'],
  apps: ['atl','mia','ewr','dfw','ord','iad','slc','pdx','las'],
  replicas: ['cdg','ord','sjc','sin','syd','fra'],
};
const entries: Experiment[] = [];
function add(id: string, provider: string, service: string, topic: string, operation: string, extra: Partial<Experiment> = {}) {
  entries.push({ id, provider, service, topic, operation, access: 'HTTPS', cache: 'Not established',
    probes: null, backend: 'Placement not established', warmup: 'Connection opened just before',
    connection: 'Open connection', requestsPerProbe: 1, network: 'IPv4 or IPv6', ...extra });
}
const sizes = [['100b',100],['10kb',10000],['1mb',1000000]] as const;
for (const region of ['enam','wnam','weur','eeur','apac','oc']) {
  for (const op of ['upload','download']) for (const [size, bytes] of (region === 'weur' ? sizes : [sizes[1]])) {
    add(`cloudflare-r2-${region}-${op}-${size}`, 'Cloudflare','R2','storage',op === 'upload' ? 'Upload' : 'Download', {
      variant: region.toUpperCase(), payloadBytes: bytes, access: 'S3 API', probes: PROBES[region], backend: `Bucket in ${region.toUpperCase()}`,
      warmup: 'Another S3 request just before', match: `s3:${region}:${op}:${bytes}`,
      note: op === 'download' ? 'Download object size follows configuration; deployed object contents are not verified.' : undefined,
    });
  }
}
for (const [prefix, provider, service, region, backend] of [
  ['aws-storage-enam','Amazon','S3','enam','us-east-1'],
  ['googlecloud-storage-enam','Google Cloud','Cloud Storage','enam','us-east4'],
  ['azure-storage-enam','Microsoft Azure','Blob Storage','enam','eastus'],
  ['backblaze-b2-wnam','Backblaze','B2','wnam','us-west-004 endpoint'],
  ['backblaze-b2-enam','Backblaze','B2','enam','us-east-005 endpoint (Virginia)'],
  ['fly-tigris-enam','Tigris','Object Storage','enam','Bucket kept in Ashburn'],
  ['bunny-storage-enam','Bunny','Storage','enam','New York, on hard disks'],
  ['neon-storage-enam','Neon','Object Storage','enam','us-east-1'],
  ['fastly-storage-enam','Fastly','Object Storage','enam','us-east-1'],
  ['xenyth-os-iad','Xenyth','Object Storage','enam','IAD endpoint'],
  ['fly-tigris','Tigris','Object Storage','tigris','Global service endpoint; object placement unknown'],
]) for (const op of ['upload','download']) add(`${prefix}-${op}-10kb`, provider,service,'storage',op === 'upload' ? 'Upload' : 'Download', {
  variant: region === 'tigris' ? undefined : region.toUpperCase(), payloadBytes:10000, access: prefix === 'azure-storage-enam' ? 'Blob API' : 'S3 API', probes: prefix === 'xenyth-os-iad' ? [...PROBES.enam,'yyz'] : PROBES[region], backend,
  warmup:'Another S3 request just before', network: prefix === 'xenyth-os-iad' || prefix === 'bunny-storage-enam' ? 'IPv4' : 'IPv4 or IPv6', match:`s3:${region}:${op}:10000`,
  ...(prefix === 'neon-storage-enam' ? {note:'Runs every 2 minutes.'} : {}),
});
for (const [suffix, operation, access] of [['upload','Upload','HTTP storage API'],['s3upload','Upload','S3 API'],['s3download','Download','S3 API']])
  add(`bunny-ssdstorage-${suffix}-10kb`,'Bunny','SSD Storage','storage',operation,{payloadBytes:10000,access,probes:PROBES.bunny,backend:'Frankfurt primary',network:'IPv4',warmup:'Another request just before',match: operation === 'Upload' ? 'bunny-upload-access' : undefined});
for (const region of ['enam','eeur']) add(`cloudflare-r2-${region}-upload-worker-10kb`,'Cloudflare','R2','storage','Upload',{
  variant:region.toUpperCase(),payloadBytes:10000,access:'Worker binding',probes:PROBES[region],backend:`Bucket in ${region.toUpperCase()}`,warmup:'Another upload just before',
});
for (const [size,bytes] of sizes) add(`cloudflare-kv-upload-${size}`,'Cloudflare','KV','kv','Write',{
  payloadBytes:bytes,access:'Worker binding',probes:PROBES.kv,backend:'KV; backend placement not specified',cache:'Written key expires after 60 seconds',warmup:'Another upload just before',
});
add('fastly-kv-upload-10kb','Fastly','KV','kv','Write',{payloadBytes:10000,access:'Compute binding',probes:PROBES.fastlykv,network:'IPv4',warmup:'Another upload just before'});
for (const type of ['sqlite','kv']) add(`cloudflare-durableobjects-${type}-upload-10kb`,'Cloudflare',`Durable Objects · ${type === 'sqlite' ? 'SQLite' : 'KV'} storage`,'kv','Write',{
  payloadBytes:10000,access:'Worker → Durable Object',probes:PROBES.objects,backend:'Object identity determines placement; actual placement unverified',warmup:'Another upload just before',match:'do-storage-write',note:'Transaction and storage sync; includes the Worker-to-object request path.',
});
for (const [prefix,service] of [['cloudflare-d1','D1'],['turso-db','Turso']]) add(`${prefix}-enam-upload-worker-10kb`,prefix === 'cloudflare-d1' ? 'Cloudflare' : 'Turso',service,'sql','Write',{
  payloadBytes:10000,access:'Worker → database',probes:PROBES.enam,backend:'Database in the eastern US',warmup:service === 'D1' ? 'Another write just before' : 'Another upload just before',
});
for (const [size,bytes] of sizes) add(`cloudflare-kv-uncached-${size}`,'Cloudflare','KV','kv','Read',{payloadBytes:bytes,access:'Worker binding',cache:'60-second cache TTL',backend:'KV; backend placement not specified'});
add('cloudflare-kv-cached-10kb','Cloudflare','KV','kv','Read',{payloadBytes:10000,access:'Worker binding',cache:'Long cache TTL',backend:'KV; backend placement not specified'});
for (const mode of ['cached','uncached']) {
  add(`cloudflare-r2-${mode}-10kb`,'Cloudflare','R2','storage','Read',{payloadBytes:10000,access:'Worker binding',cache:mode === 'cached' ? 'Cache API enabled' : 'Direct R2 read',backend:'The bucket nearest to the Worker'});
  add(`bunny-ssdstorage-${mode}-10kb`,'Bunny','SSD Storage','assets','Static file',{payloadBytes:10000,access:'CDN',network:'IPv4',cache:mode === 'cached' ? 'Cached by the CDN' : 'Cache off',backend:'Storage replicated across configured locations · Standard network'});
}
add('cloudflare-r2-uploadanddownload-enam-worker-10kb','Cloudflare','R2','storage','Read after upload',{payloadBytes:10000,access:'Worker binding',probes:PROBES.enam,backend:'Bucket in ENAM',warmup:'Uploads a fresh per-location object before timed read',cache:'Intended direct read; deployed cache behavior requires verification',note:'Local R2 cache toggle checks parameter presence, so cache=false must not be interpreted as verified bypass.'});
add('bunny-highvolume-ssdstorage-cached-10kb','Bunny','SSD Storage · High Volume','assets','Static file',{payloadBytes:10000,access:'CDN',network:'IPv4',cache:'Cached by the CDN',backend:'Storage replicated across configured locations · High Volume network'});
for (const [id,provider,service] of [
  ['bunny-scripts-uncached-10kb','Bunny','Edge Scripting'],['fastly-compute-uncached-10kb','Fastly','Compute'],['vercel-functions-uncached-10kb','Vercel','Edge Functions'],['cloudflare-worker-uncached-10kb','Cloudflare','Workers'],
]) add(id,provider,service,'compute','Code response',{payloadNote:'About 10 kB',cache:'Not cached',backend:'At the edge',network:provider === 'Cloudflare' ? 'IPv4 or IPv6' : 'IPv4',requestsPerProbe:provider === 'Cloudflare' ? 5 : 1,plan:provider === 'Cloudflare' ? 'Enterprise' : undefined,note:provider === 'Vercel' ? 'Runs every 4 minutes.' : undefined,match:'edge-code-10kb'});
for (const [suffix,plan,variant] of [
  ['free-plan','Free'],['free-plan-newips','Free','New IPs'],['pro-plan','Pro'],['business-plan','Business'],['argo','Free','Argo'],['spectrum','Enterprise','Spectrum'],
]) add(`cloudflare-worker-uncached-10kb-${suffix}`,'Cloudflare','Workers','compute','Code response',{payloadNote:'About 10 kB',plan,requestsPerProbe:5,routing:true,variant,backend:'At the edge',cache:'Not cached'});
for (const [suffix,cache] of [['cached-10kb','Cache on'],['uncached-behind-cdn-10kb','Cache off (no-store)']])
  add(`cloudflare-worker-${suffix}`,'Cloudflare','Workers','caching','Code response',{payloadBytes:10240,requestsPerProbe:5,plan:'Enterprise',cache,backend:'At the edge',note:'Local script payload is 10,240 bytes. Cached responses can bypass Worker execution.'});
for (const [id,service,cache] of [
  ['cloudflare-worker-uncached-hello-world-nokeepalive','Workers','Not cached'],
  ['cloudflare-worker-cached-hello-world-nokeepalive','Workers','Cache on'],
  ['cloudflare-python-worker-uncached-hello-world-nokeepalive','Python Workers','Not cached'],
]) add(id,'Cloudflare',service,'compute','Code response',{plan:'Enterprise',cache,backend:'At the edge',warmup:'No probe warmup',connection:'Fresh connection',note:'Does not establish a cold runtime.'});
add('cloudflare-python-worker-uncached-hello-world','Cloudflare','Python Workers','compute','Code response',{plan:'Enterprise',backend:'At the edge'});
add('aws-cloudfront-functions-helloworld','Amazon','CloudFront Functions','compute','Code response',{backend:'At the edge',payloadNote:'Hello-world response; size unverified'});
add('cloudflare-secretsstore-binding-hello-world','Cloudflare','Secrets Store','kv','Read',{access:'Worker binding',plan:'Enterprise',payloadNote:'Small secret value; size unverified'});
for (const [id,service,access] of [['pages','Pages','Direct asset'],['workerassets','Workers Assets','Direct asset'],['workerassets-binding','Workers Assets','Worker → asset binding']])
  add(`cloudflare-${id}-uncached-10kb`,'Cloudflare',service,'assets','Static file',{payloadBytes:10000,access,backend:'Static asset service',cache:'Cached by the service',plan:id === 'pages' ? undefined : 'Enterprise'});
add('fastly-kv-cached-10kb','Fastly','KV','kv','Read',{payloadBytes:10000,access:'Compute binding',network:'IPv4',cache:'Caching unknown'});
add('cloudflare-durableobjects-uncached-10kb','Cloudflare','Durable Objects','kv','Fresh object response',{payloadBytes:10000,access:'Worker → Durable Object',backend:'New object identity per request; placement unverified',note:'Response test, not a storage read benchmark.'});
for (const region of ['enam','wnam','weur','eeur','apac','oc']) add(`cloudflare-d1-${region}-worker`,'Cloudflare','D1','sql','Simple query',{
  variant:region.toUpperCase(),access:'Worker binding',probes:region === 'eeur' ? PROBES.eeur.filter(p=>p!=='txl') : PROBES[region],backend:`Database in ${region.toUpperCase()}`,warmup:'The same query just before',note:'Response size is not inferred from the job description.',
});
add('bunny-database-enam-script','Bunny','Database','sql','Query',{probes:PROBES.enam,access:'Edge script → database',backend:'Database in Atlanta',warmup:'The same query just before',note:'The same query as on D1.'});
for (const cold of [false,true]) add(`cloudflare-d1-read-replicas${cold ? '-coldstart' : ''}`,'Cloudflare','D1','sql','Replica query',{
  variant:cold ? 'Connection prewarm only' : 'Database prewarm',probes:cold ? PROBES.replicas : null,access:'Worker binding',backend:'ENAM primary; first-unconstrained replica session',warmup:cold ? 'Connection prewarm only; no database prewarm' : 'Database query prewarm',note:'No guarantee that individual requests encounter a cold database.',
});
add('turso-db-enam-worker','Turso','Turso','sql','Read',{probes:PROBES.enam,access:'Worker → database',backend:'Database in the eastern US',note:'Verify query/result equivalence before ranking against D1.'});
for (const [prefix,provider,service] of [['cloudflare-d1','Cloudflare','D1'],['turso-db','Turso','Turso']]) add(`${prefix}-enam-worker-storageselect`,provider,service,'sql','Expensive query',{
  probes:PROBES.enam,access:'Worker → database',backend:'Database in the eastern US',warmup:service === 'D1' ? 'The same query just before' : 'Connection opened just before',note:'Query and warmup differences are descriptive; no automatic ranking.',
});
for (const [prefix,provider,service,backend] of [
  ['cloudflare-containers','Cloudflare','Containers','US; individual container placement unverified'],
  ['googlecloud-run','Google Cloud','Cloud Run','us-east4'],['aws-lambda','Amazon','Lambda','us-east-1'],['azure-containerapp','Microsoft Azure','Container Apps','eastus2'],
]) add(`${prefix}-uncached-hello-world`,provider,service,'applications','Hello-world response',{
  probes:PROBES.apps,backend,match:'us-app-hello',note:'ASP.NET Core response after probe prewarm; includes network and hosting path.',
});
add('aws-lambda-uncached-hello-world-go','Amazon','Lambda in Go','applications','Hello-world response',{
  probes:PROBES.apps,backend:'us-east-1',match:'us-app-hello',note:'Go response after probe prewarm, on the same size of function as the ASP.NET Core one; includes network and hosting path.',
});
for (const [id,provider,service,access,backend,note] of [
  ['aws-dynamodb-enam-lambda','Amazon','DynamoDB','Lambda → database','us-east-1','Reads one small item, with strong consistency.'],
  ['aws-dsql-enam-lambda','Amazon','Aurora DSQL','Lambda → database','us-east-1','Reads one small row and gets a random value back.'],
  ['azure-cosmosdb-enam-containerapp','Microsoft Azure','Cosmos DB','Container app → database','East US 2','Reads one small item, with the default (session) consistency.'],
]) add(id,provider,service,'sql','Read',{probes:PROBES.enam,access,backend:`${id.startsWith('azure') ? 'App' : 'Function'} and database in ${backend}`,warmup:'The same read just before',note});
add('googlecloud-sql-uncached-hello-world','Google Cloud','Cloud Run + Cloud SQL','sql','Application database query',{backend:'Cloud Run and database in us-central1 (Iowa)',note:'Go application plus PostgreSQL; not the ASP.NET hello-world workload.'});
for (const [id,provider,service,cache] of [
  ['googlecloud-cdn','Google Cloud','Cloud CDN','Cached by the CDN'],['azure-frontdoor','Microsoft Azure','Front Door','Cached by the CDN'],['vercel','Vercel','CDN','Cached by the service'],
  ['fastly-cdn','Fastly','CDN','Kept for a day by the file\'s own headers'],['aws-cloudfront','Amazon','CloudFront','Kept for a day by the file\'s own headers'],
]) add(`${id}-cached-static`,provider,service,'assets','Static file',{payloadNote:'Under 100 bytes',access:'CDN',cache,backend:'Edge cache',note:`Runs every ${id === 'vercel' ? 30 : id === 'fastly-cdn' ? 5 : 10} minutes.`});
for (const [prefix,provider,service,payload] of [
  ['cloudflare-cdn','Cloudflare','CDN',{payloadBytes:10240}],['aws-cloudfront','Amazon','CloudFront',{payloadNote:'Under 100 bytes'}],
  ['googlecloud-cdn','Google Cloud','Cloud CDN',{payloadNote:'Under 100 bytes'}],['fastly-compute','Fastly','Compute',{payloadNote:'About 10 kB'}],
] as const) for (const version of [2,3]) add(`${prefix}-http${version}-nokeepalive`,provider,service,'assets','Small file',{
  ...payload,variant:`HTTP/${version}`,backend:prefix === 'fastly-compute' ? 'At the edge' : 'Edge cache',network:provider === 'Fastly' ? 'IPv4' : 'IPv4 or IPv6',
  warmup:'No probe warmup',connection:'Fresh connection',note:'Runs every 10 minutes. The time includes opening the connection, but not the DNS lookup.',
});
add('fly-tigris-uncached-10kb','Tigris','Public object delivery','assets','Static file',{payloadBytes:10000,backend:'Global service endpoint; object placement unknown',network:'IPv4 or IPv6, only IPv4 from ICN',cache:'Caching unknown'});
add('neon-functions-uncached-hello-world','Neon','Functions','applications','Hello-world response',{
  probes:PROBES.apps,backend:'us-east-1',match:'us-app-hello',note:'A small JavaScript program, not the ASP.NET Core app. Runs every 5 minutes, with a request just before to wake it up.',
});
add('railway-cdn-cached-static','Railway','CDN','assets','Static file',{payloadBytes:100,access:'CDN',cache:'Cached by the CDN',backend:'Edge cache',note:'Runs every 10 minutes.'});
export const EXPERIMENTS: ReadonlyMap<string, Experiment> = new Map(entries.map(e=>[e.id,e]));
export const experiment = (id: string) => EXPERIMENTS.get(id);
/** When Bunny's warm-up became a real query. Before, it only reached the script, so every time includes connecting to the database. */
export const BUNNY_DB_WARM_FROM = Date.parse('2026-12-31T03:05:00Z');
/** What to know about older times in a chart that starts at `from`. Empty when there is nothing. */
export function changeNote(ids: string[], from: number): string {
  if (!ids.includes('bunny-database-enam-script') || from >= BUNNY_DB_WARM_FROM) return '';
  return `Until 31 December 2026, 03:05 UTC, Bunny Database's times include connecting to the database, because our warm-up didn't reach it. Since then they are shorter.`;
}
export function experimentLabel(e: Experiment) {
  return [e.provider,e.service,e.operation,e.payloadBytes ? (e.payloadBytes === 1000000 ? '1 MB' : e.payloadBytes === 10000 ? '10 kB' : `${e.payloadBytes.toLocaleString('en-US')} B`) : e.payloadNote,
    e.plan ? `${e.plan} zone` : '', e.cache !== 'Not established' ? e.cache : '',
    e.variant, e.connection === 'Fresh connection' ? 'Fresh connection' : '',
    // What we couldn't confirm belongs in the details, not the name.
    e.access].filter(part => part && !/unverified|requires verification|not established/i.test(part)).join(' · ');
}
export function experimentDetails(e: Experiment): string {
  return [e.operation, e.payloadBytes ? `${e.payloadBytes.toLocaleString('en-US')} bytes` : e.payloadNote, e.access,
    `Configured probes: ${e.probes ? e.probes.map(p=>p.toUpperCase()).join(', ') : 'all enabled locations'}`,
    `Backend: ${e.backend}`,e.cache,e.warmup,e.connection,e.network,`${e.requestsPerProbe} measured request(s) per probe per run`,e.plan ? `${e.plan} zone plan` : '',e.note,
  ].filter(Boolean).join(' · ');
}
/** null = all enabled; [] = no common eligible location. */
export function sharedProbes(ids: string[]): string[] | null {
  const definitions = ids.map(experiment);
  if (definitions.some(e=>!e)) return [];
  const restricted = definitions.flatMap(e=>e?.probes ? [e.probes] : []);
  return restricted.length ? restricted[0].filter(p=>restricted.every(list=>list.includes(p))) : null;
}
