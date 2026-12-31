# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What This Project Does

This is the frontend website for Action-Delay-API — it displays real-time propagation delay metrics for Cloudflare and Bunny CDN configuration changes. It fetches data from the backend API at `https://delay.cloudflare.chaika.me` and receives live updates as server-sent events.

## Commands

All commands run from this directory using pnpm:

```bash
pnpm install          # Install dependencies
pnpm dev              # Dev server at localhost:4321
pnpm build            # Type-check + build to ./dist (delay.chaika.me)
pnpm build:google     # The same for the Google Cloud site (delay.gcp.chaika.me)
pnpm build:aws        # The same for the AWS site (delay.aws.chaika.me)
pnpm build:azure      # The same for the Azure site (delay.azure.chaika.me)
pnpm build:vercel     # The same for the Vercel site (delay.vercel.chaika.me)
pnpm build:fastly     # The same for the Fastly site (delay.fastly.chaika.me)
pnpm build:bunny      # The same for the Bunny site (delay.bunny.chaika.me), into ./dist-bunny
pnpm deploy:bunny     # Upload and publish ./dist-bunny (needs the bunny CLI, signed in)
pnpm preview          # Preview production build locally
pnpm pagespreview     # Preview via Wrangler (simulates CF Pages environment)
```

## Architecture

**Stack:** Astro 7 (SSR, server output) + Preact + Tailwind CSS 4, deployed to Cloudflare Workers via `@astrojs/cloudflare` adapter.

**Tailwind 4:** loaded with `@tailwindcss/vite` and `@import "tailwindcss"` at the top of `src/styles/global.css` (no `tailwind.config`). The site's own size/shadow tokens are `--fs-*` and `--elevation-*`. Don't name CSS variables `--text-*`, `--shadow-*`, `--color-*` etc., because Tailwind reads those names for its utilities, and an unlayered `:root` definition silently changes every `text-xl`/`shadow-md`. Element rules in `global.css` sit in `@layer base` so utilities still override them; class rules stay unlayered and win over utilities, as they did under v3.

**Key architectural decisions:**
- Pages fetch data server-side at render time from the backend API, then pass it to the client via `define:vars` / `globalThis` for live updates
- Preact is used with React compat mode (`@astrojs/preact` with `compat: true`) — React imports work but resolve to Preact
- `plotly.js-basic-dist-min` is bundled inline (not external) due to SSR/Vite requirements — configured in `astro.config.mjs` under `vite.ssr.noExternal`
- All Preact graph components must use `client:only="preact"` directive

**Seven sites from this code:** delay.chaika.me (Cloudflare), delay.gcp.chaika.me (Google Cloud, Worker `action-delay-api-website-google`),
delay.aws.chaika.me (AWS, Worker `action-delay-api-website-aws`), delay.azure.chaika.me (Azure, Worker `action-delay-api-website-azure`), delay.vercel.chaika.me (Vercel, Worker
`action-delay-api-website-vercel`), delay.fastly.chaika.me (Fastly, Worker `action-delay-api-website-fastly`) and delay.bunny.chaika.me (Bunny Edge Scripting, see "Deployment").
`CLOUDFLARE_ENV=google`, `aws`, `azure`, `vercel`, `fastly` or `bunny` at build time sets `__SITE__` (and picks `[env.*]` in `wrangler.toml`);
`src/lib/provider.ts` turns that into `isMain`, `forSite({ cloudflare, bunny, google, aws, azure, vercel, fastly })`, `PROVIDER`, `API_URL`,
`DELAY_TYPE` etc. Use those rather than writing "Cloudflare", `CloudflareDelay` or the API's address in a shared page. The others have status, delay,
performance (`PerfOwn.astro`, the tests named after them, such as `googlecloud-` or `azure-`; a site without any has no page, see `HAS_PERF`), locations (no PoP or routing columns) and about; `notOnThisSite`
lists what they answer with a 404. Texts for agents, sitemap and icons (`public/og-*.png`, `public/*.webmanifest`) follow the same switch.

**Switcher:** `SiteSwitcher.astro` (Cloudflare | Bunny | Google Cloud | AWS | Azure | Vercel | Fastly, above the menu) links each page to the matching one on the other sites
(`matchingPath` in `src/data/sites.ts`; a job goes to the same change's job, see `SAME_CHANGE`). Checks: `pnpm test:sites`.

**Slow changes:** load balancer, Cloud Armor, Front Door and Fastly service changes take up to minutes, so `SLOW_CHANGES` in `data/jobHealth.ts` keeps showing their last finished
run until one in progress passes 5 minutes (15 for Front Door, 3 for Fastly).

**Cron** is measured as the time since its previous run; its delay is what's over a minute. Use `jobDuration` (`lib/duration.ts`) for any delay job's time.

**Site sections:**
- `/` — landing page with monitoring type overview cards
- `/delay` — Cloudflare propagation delay jobs grid with filter, stats bar (overall analytics), incident badges
- `/job/[internalJobName]` — one delay job, everything in view (nothing folded): figures and live status, the run replay, the same change elsewhere, locations by region, one time chart with failures under it, last 7 days, time of day, failures, every location. Jobs that aren't in `PROPAGATION_DELAY_JOBS` have no locations
- `/delay/overview` — aggregated overview SmartGraph
- `/perf/[internalJobName]` — one performance test, the same way: the map and rows by region first (`PlaceTimes.jsx`), then the same test elsewhere (`SameTest.astro`)
- `/ai` — Workers AI models as cards grouped by task (`AiModels.astro`), with a row of featured ones (`AI_FEATURED`) and a summary on top (`AiSummary.astro`): how many answer as usual right now, and when each one had trouble in the last 24 hours. A model is only compared with its own usual time (`lib/aiModels.ts`), never ranked by speed, since better models are slower by nature. **Slow** = its typical answer takes longer than nine in ten usually do, and at least half a second longer than usual; **failing** = 5% or more of its requests. A model's task is read from its job description, so a new kind of test needs a line in `AI_TASKS`. Server-rendered, edge-cached 5 minutes. Logic checks: `pnpm test:ai`
- `/ai/[internalJobName]` — one AI model: the time chart, last 7 days, time of day, failures and its few locations
- `/ai/overview` — AI jobs overview SmartGraph
- `/status` — Cloudflare status
- `/locations` — edge agent browser: summary tiles, Core regions + status.delay.chaika.me link, region-grouped table with live status, Enterprise vs Free PoP (from the `cloudflare-worker-uncached-10kb-spectrum` job, labelled "Enterprise", and `-free-plan`; per-location `coloId`), provider + ASN (AS205398 highlighted), path-to-CF, CF latency; per-location PoP history (ColoTimelineChartLazy); text filter + chips. Status/colo logic in `src/lib/locationStatus.ts`. Status comes from `/v2/locations` `roster` (the roster health checks: ok → Active, degraded → Degraded, down → Down) and falls back to "a job run in the last 10 minutes" when the API can't reach the roster; never the `LocationData.enabled` flag. The Core region cards mark the one the visitor reaches by reading `X-Location-Header` from a browser fetch (the API lists it in `Access-Control-Expose-Headers`)
- `/locations/[name]` — one probe location: its network and PoP, yesterday's median per propagation job here against every location (`lib/locationDelays.ts`, one GraphQL request, cached 5 minutes), a week of Worker deploys, and the same served-from panels as `/locations`. In the sitemap; unknown names are a 404
- `/routing` — where each plan's requests are served (`CloudflareRouting.jsx`), answer first, the same shape on Live and every range (`RegionOverview.jsx`): a one-sentence headline, a card each for North America and Europe (share to another continent vs usual, top destinations, bars over time from the region chart's endpoint (`lib/regionRouting.ts`) or Live's minutes, every plan's share) and an "Elsewhere" line; range views add one whole-fleet line (`RangeOverview.jsx`). Then the "sent to another continent" list (North America / Europe open; elsewhere and "as usual" folded), the hour-of-day heatmap (continents), a region-tabbed time chart, then the location × plan grid (folded). **Rerouted means served from another continent**; a slower city on the same continent isn't counted (only the added-latency figures and the per-location panel reflect it). "Unusual" = the other-continent share is `RANGE_UNUSUAL_EXCESS` (0.05) above the location's previous 7 days (`baseline` in `/api/routing-summary`; Live: `UNUSUAL_EXCESS` 0.25 against the same hours of the previous 7 days, `sameHoursWindows`), via `isUnusual` / `routingBaseline`. That usual level comes from adp-proxy's `routingCounts` (rollups: counts only, no latency), so its windows have to line up with the rollup's buckets (12 hours, or 30 minutes for Live). Probes with no known PoP (failed, or an unlisted colo) are left out of every share; Live names locations where they reach `LIVE_REROUTED_SHARE` (`noColo`). Logic checks: `pnpm test:routing`. One two-colour language everywhere (`RoutingLegend.jsx`: home continent / another continent). Live mode (`?live`, last 15 minutes from `/api/routing-live`). Data from adp-proxy's `perfProbes` via `lib/servedFrom.ts`, except the bars and the heatmap, which only need totals per continent. The heatmap and the chart (with its 1 MB library) load after the summary, when nearly on screen (`useNearScreen.js`), so they don't hold up the answer. `/routing-beta` redirects here
- `/digest` — unlinked, noindex: an AI-written summary of the whole site (`/api/digest`, edge-cached 5 minutes, or one when the model fails). Six areas (Cloudflare delay, routing, then Bunny delay, Google Cloud delay, Workers AI, Cloudflare perf), grouped on the page under Potential issues / Mostly healthy / Healthy. The category of each is computed in `lib/siteDigest.ts` (`STATUSES`; rules in the comment there), never by the model, which only writes one short line per non-healthy area plus an overall line (`digestLines` splits them); overall is the worse of Cloudflare delay and routing only. Routing reaches the model with only its unusual locations (no routine names, no last-24-hours view). The model (`MODEL` in `api/digest.ts`, run with `reasoning_effort: "none"`) sees only the facts from `lib/siteDigest.ts` (which wraps `lib/routingDigest.ts` and the `/api/overview` payloads, plus a `perf` overview kind used only here), with durations pre-formatted so it quotes rather than converts; `unverifiedNumbers` lists any number in the text that isn't in those facts, and the page shows the facts under the summary. A job stands out at ±`STANDOUT_PERCENT` (20) against its previous six days, `NOTABLE_ERRORS` (10) in 24 h, or a failed/slow latest run; delay jobs also need the figure itself to reach `DELAY_FLOOR_MS` (3 s: under a few seconds is quick whatever the percentage), and a slow run means twice the 24 h p99. The page shell renders at once and `components/Digest.jsx` loads the summary into it. `/routing-digest` redirects here. Logic checks: `pnpm test:digest`
- `/clouds` — unlinked, noindex: a tick or a cross for the main services of each cloud (`lib/clouds.ts`), from the performance tests and the DNS jobs' questions to each provider's name servers, over the last 10 minutes (35 for tests that run less often). Only whether services answer: no delay figures and no Workers AI, on purpose. A tick needs 80% to work in **every** test of the service, so one R2 region that fails isn't hidden by the others, and a cross names the failing part (`PARTS`). Outcomes that are our own probes' fault don't count, and no data is not a cross. Services in several regions show the middle region's response time. Under the headline: when it was checked, and the times a service had a failing test in the last 24 hours (`cloudProblems`, ten-minute steps). Logic checks: `pnpm test:clouds`
- `/perf` (`PerfCompare.astro`; `/compare` redirects here) — six cards with ready-made comparisons (`STORIES`), or put any two things on one axis (jobs, providers, models, regions). The only
  page backed by the **GraphQL** endpoint rather than the REST API; see "Comparison" below
- `/graph/[...type]` — standalone fullscreen graph pages

## For search engines and agents

All answered by this Worker; check with `POST https://isitagentready.com/api/scan {"url": "https://delay.chaika.me"}`.

- `src/components/MainHead.astro` writes the canonical link (one trailing slash, no query), the social card
  (`public/og.png`), JSON-LD (`structured` prop of `BaseLayout`) and `noindex` (404, `/digest`, `/graph` embeds).
  It appends the site name to every title. `src/lib/site.ts` holds the site's name and URLs; `isFilePath` lists
  file endings explicitly because model names end in things like `-v1.5`.
- `src/middleware.ts`: a page asked for with `Accept: text/markdown`, or at its address plus `.md` (`/about.md`,
  `/job/worker.md`, `/index.md`), is rendered as usual and converted by `src/lib/markdown.ts` (only `<main>` is
  kept; `role="status"` and `cursor-help` elements are dropped). Charts are client-only, so detail pages
  also carry `HistoryTable.astro` (the last 7 full days, `lib/history.ts`) and the server-rendered location figures and `/perf` a `PerfIndex.astro` list (every test, and every comparison but those of how long changes take, which are at the end of `/delay`; one filter),
  which are what crawlers and the Markdown get. The analytics API's first bucket is wrong when it starts exactly
  on the range: ask for a day more and drop it. HTML pages get `Vary: Accept` and `Link` headers. The middleware also answers
  `/.well-known/*`, `/mcp` and `/mcp/server-card` from `src/lib/agent/` (API catalog, AI catalog, agent skill,
  search, and a stateless MCP server with five read-only tools).
- `src/pages/robots.txt.ts` (everything allowed, AI crawlers named, Content-Signal all yes, AI training included),
  `sitemap.xml.ts` (index), `sitemap-pages.xml.ts` (fixed list; add a new page there), `sitemap-jobs.xml.ts` (every
  delay, perf and AI job that ran in the last week, from the API), `llms.txt.ts`, `llms-full.txt.ts`.
- The texts are in `src/lib/agent/docs.ts` and describe the REST API endpoint by endpoint. They were checked
  against live responses: when the API changes, change them too. `src/lib/agent/data.ts` is the shared job list
  (`catalog()`: hidden jobs and anything not run in a week are left out).
- `BaseLayout.astro` registers three WebMCP tools on page load (`get_status`, `get_job`, `search_site`).
- An unknown job name on `/job/`, `/perf/` or `/ai/` answers the 404 page with status 404.
- Checks: `pnpm test:markdown` (converter, path helpers, sitemap XML, what `/mcp` accepts).
- Not offered on purpose, since the site has no sign-in and no agent of its own: OAuth/OIDC discovery, protected
  resource metadata, `auth.md`, an A2A agent card, Personal Agent Protocol.

## Component Patterns

### JobDisplay.astro
Card for a single job. Props: `job: Job`, `stats: QuickStats[]`, `type: string`, `hasIncident?: boolean`.
- Renders server-side with initial data; DOM IDs targeted by the live scripts for live updates:
  - `delayNumber${internalJobName}`, `delayUnit${internalJobName}`, `pending${internalJobName}`, `lastUpdate${internalJobName}`
  - `peak${internalJobName}`, `peak-period${internalJobName}`
  - `median1d${internalJobName}`, `median30d${internalJobName}`, `median${internalJobName}` (90d)
- Shows a red `Incident` badge (absolute top-right) when `hasIncident` is true
- Shows predicted delay line at bottom when `job.predictedDelayLengthMs > 0`
- Card outer div has `id="${internalJobName}grid"` — used by the filter script on listing pages

### Graph Components (`src/components/graph/`)

- **`analytics.js`** — shared normalization for `/v2` analytics responses; every graph should
  read its series through it rather than mapping `points` directly. Exports `seriesFromResponse`
  (response → `[{x, y}]` for one metric), `completeBuckets` (raw points, filtered) and
  `metricKey`. It removes two classes of bad point:
  - the synthetic **in-flight run** point the API appends when a job is mid-run (`undeployed: true`,
    value = elapsed-so-far). It is not comparable to completed runs, and because `undeployed`
    serializes ahead of the metric properties, any "first key that isn't `timePeriod`" extraction
    reads `true` and plots a `1`.
  - **partial first/last buckets**. The ClickHouse queries bucket with `toStartOfInterval()` but
    filter `run_time > start and run_time < end`, so the edge buckets cover only part of the
    requested window and can be a single run. Identified via `groupByMinutesInterval`, which every
    analytics endpoint returns. Charts therefore lag by up to one bucket interval — intentional.
- **`SmartGraph.js`** — Preact/Plotly time-series graph. Props: `endpoint`, `label`, `options` (array of metric keys), `defaultOption`, `fullscreen`. Supports all run-length and API latency metrics plus `MedianEdgeResponseLatency` / `AvgEdgeResponseLatency` / `MinEdgeResponseLatency` / `MaxEdgeResponseLatency`. Shows `animate-pulse` skeleton while loading with no data yet. Zoom on plot triggers custom date range fetch.
- **`ErrorGraph.js`** — Preact/Plotly stacked bar chart for error occurrences. Shows skeleton while loading. Props: `endpoint`, `label`, `fullscreen`.

### Comparison (`/compare`, `src/lib/compare/`, `src/pages/api/compare*`)

The one part of the site that reads from **adp-proxy's GraphQL endpoint** instead of the
`/v2` REST API. REST has no way to ask for "A vs B on one aligned time axis"; GraphQL
answers it in a single request with one bucket width for every line.

The endpoint is `https://delay.cloudflare.chaika.me/api/internal/graphql` — the same host and hostname as
the REST API. nginx passes that one path to adp-proxy (`Action-Delay-API-ClickHouse-Proxy` in this repo) on
`127.0.0.1:8124` and everything else to the REST API. adp-proxy's other route is a ClickHouse SQL
passthrough that must never be exposed.

The browser never calls the endpoint — `/api/compare` does, server-side. That is why it
needs no CORS handling.

For local dev, copy `.env.example` to `.env` to point at a proxy on localhost. The override
is required rather than optional: wrangler's `[vars]` are loaded in `astro dev` too, so
`graphqlEndpoint()` prefers the `.env` value when `import.meta.env.DEV` — otherwise the
production URL would be unconditional and dev could never reach a local proxy.

**Regions are a filter, not a dimension.** There is no region column in ClickHouse. A
region series names that region's locations in `filters.locationName` and deliberately
does *not* select `locationName`, so adp-proxy groups by time alone and ClickHouse merges
the per-location `quantilesState`/`avgState` digests into each bucket. That yields a real
regional median. Selecting `locationName` instead would return one line per location and
leave the rollup to the browser, where medians cannot be averaged. `OverTime.jsx` splits a job by region the same way. Region membership comes
from `/v2/locations` grouped by **`friendlyRegionName`**, matching the backend's
`CacheSingletonService`. The sibling `region` field is the Cloudflare LB code (`weur`,
`enam`) and grouping on it silently produces empty series.

Seven regions are populated — AS, EU, NA, OC, SA, AF, ME — so one job split by region is
seven of the ten root fields `maxRootFields` allows, and two jobs will not fit.
`ManualBuilder` blocks that rather than letting the endpoint 400. Note the sizes are very
uneven (EU 24 locations, ME 1), so some "regional" medians rest on a single probe.

**Bucket alignment.** Tiered families snap to adp-proxy's interval ladder; tier-less ones
(`websocketMonitoring`, `yabs`) compute `ceil(span / maxPoints)`. Mixing them in one chart
gives e.g. 30-minute against 21-minute buckets with nothing on screen to say so. `gql.ts`
re-requests the narrower series at `span / widest` to land them on the same width, and
labels the intervals when it cannot converge.

**The AI is not a query author.** `/api/compare/interpret` has Workers AI emit a JSON
*spec*, which `validateSpec()` checks against `catalog.ts` before any document is built —
unknown families, metrics, ops and dimensions are rejected, never repaired. The model
never writes GraphQL, never names a table, and emits `rangeDays` rather than absolute
dates. `/api/compare/narrate` receives only the deterministic statistics from `facts.ts`,
never the point arrays, so every number it can quote was computed here.

Files: `catalog.ts` (the queryable surface + labels + the validation allowlist), `spec.ts`
(the request format and its validator), `gql.ts` (document, alignment, normalization),
`facts.ts` (deterministic stats), `p90.ts` (the p90 next to each typical value, from a second query), `presets.ts` (derived presets), `curated.ts` (hand-written
sets), `scale.ts` (axis + formatting decisions, kept out of the component so they are
testable), `CompareGraph.jsx` (chart), `CompareExplorer.jsx` (state).

**Presets are derived; curated sets are not.** `presets.ts` falls out of
`DELAY_CATEGORIES`, `perfVariant` and the region map, so it tracks the job list on its own.
`curated.ts` is for sets that exist because of what the sources *are* — the CI build
runners (`pages`, `workersbuilds`, `githubactions`, `blacksmith`, `cfcontainers`),
the WebSocket comparisons — and adding one is a literal plus nothing else. Curated values
are checked against a cheap discovery query (`maxPoints:1` returns one row per distinct
source) so a renamed source drops its preset instead of rendering a blank chart.

**Delay jobs across providers** are in `propagation.ts`: a new job that matches one at another provider gets a line in
`PROPAGATION_JOBS` and its id in a `PROPAGATION_COMPARISONS` entry, and a row in `SAME_CHANGE` (`data/sites.ts`) for the
job pages and the switcher. `test:compare` fails if the second has a change the first lacks. The Fastly KV write test is left
out on purpose: it answers as fast as a response without storage, so it isn't comparable.

**Perf presets group by variant, not category.** Category was too coarse: "Object Storage"
spans 45x because it puts an 8ms cached read next to a 356ms upload. The comparable axis is
(category, operation, variantLabel) from `perfVariant()` — same operation, payload and
region, across providers.

**Some things measured wrong until they were read against live data**, and the same traps
apply to anything added here:

- **Units.** The `yabs_results` columns are bare `UInt32`. `ram`, `disk`, `speedrw` and
  `iorw` are kilobytes, not MB/GB/IOPS — a `ram` of 12514296 is 11.9 GiB. Only the
  magnitudes reveal this.
- **Zero is sometimes missing data.** Those same non-nullable columns write `0` when a run
  produced no reading — 10 of 61 buckets for most CI runners. `MetricDef.zeroIsMissing`
  drops those points. Do **not** set it where zero is real: `startdelay` is genuinely 0 for
  cfcontainers, and error counts are 0 in a quiet bucket.
- **AI run length is tokens.** `run_length` on both AI families is the output token count (0 for
  models that write no text, and 1 in older rows), so it is deliberately absent from `catalog.ts`.
  Inference time is the latency column.
- **AI error counts leave out timeouts.** `apiErrorsAi` only has requests that got an answer. For how
  often a model fails, count `aiProbes` by `outcome` (`aiModels`).

**The y-axis goes logarithmic** above a 20x spread between series medians (`scale.ts`),
because Workers delay spans 119x and SSL 176x and a linear axis renders those as one line
at the top and the rest on the floor. Never when a non-positive value is present — Plotly
drops those points silently, and they are real.

`catalog.ts` mirrors adp-proxy's schema generation: a family's root field is its config
name lower-first, a metric field is `<op><Metric>`, a dimension is both a filter argument
and a point field. Adding a family to adp-proxy's `config.yaml` requires a matching entry
here.

### Listing overview (`/delay`)

The page opens with `components/overview/ListingOverview.jsx`: status counts,
fleet median/p90 with a 7-day trend, highlight tiles, a time-of-day strip (fleet median per
hour over 7 days, `hourOfDay` indexed by UTC hour, shifted to the viewer's zone in
`TimeOfDay`), and a Table/Cards toggle. A per-region bar was removed: regional medians were
within ~0.5s of each other, while hour of day swings ~60% on /delay. The table is a sortable leaderboard (median, p90, p99,
7-day sparkline, trend, 24h errors). Its `kind="ai"` half is unused since `/ai` got its own page.

- Stats come from `GET /api/overview/{delay|ai}`, which builds **fixed** specs in
  `lib/compare/overview.ts` and runs them through `validateSpec`/`runCompare`. It takes no
  input, so it is edge-cached (`caches.default`, 5 min). Partial answers are not cached.
- Fleet and highlight numbers pool **only propagation jobs**:
  `PROPAGATION_DELAY_JOBS` in `data/jobCategories.ts`, which mirrors Core's
  `BasePropagationJob` subclasses. cron (schedule cadence), cert (issuance), queue and awsqueue (one message's delivery), workerlogs,
  logpush and the analytics jobs (pipeline lag) keep their own table rows, marked "not in
  fleet stats". Add a new propagation job to that set.
- Per-job numbers are medians of 30-minute buckets over 24h. Fleet numbers are
  real merged quantiles (filter without grouping, as in `/compare`). Trend is the last day
  against the six before it, from 6-hour buckets.
- p90/p99 need adp-proxy's `p90*`/`p99*` ops; the endpoint rejects the whole document if
  they're missing.
- Rows are server-built with `lib/overviewRows.ts` and kept live by the `adp:job-update`
  window event, which `live-delay-code.js` dispatches.
- The Cards view is the server-rendered grid. The toggle only sets
  `<html data-listing-view>`, and an inline script applies the stored choice before paint.
  If `/api/overview` fails, the page still works as it did before.
- Logic checks: `pnpm test:overview`.

### Displays (`components/displays/`, styles in `displays.css`)
Keep these few and plain: absolute times, no percent changes, and "late" only when it's seconds, since far-away locations are always a little slower.
- `RunReplay.jsx` — job pages: one run on a map, from `/api/run?job=&at=` (`lib/run.ts`). `?run=<time>` on the page links to a past run. A diamond marks where the change is made (`startOf`: Amsterdam for Bunny's jobs, Portland for the rest), and the text says when that's next to Cloudflare's core or, for purges, that they don't go through it. Land dots: `data/landMask.ts`.
- `Providers.astro` — some job pages: the same change at each provider (`lib/providers.ts`). `SameTest.astro` is the same for performance tests (`lib/sameTest.ts`): the test's group from `experimentComparisons.ts`, other providers before its own variants, read from the locations they share.
- `PlaceTimes.jsx` (map and one row of dots per region), `PlaceTable.jsx` (every location) and `Failures.jsx` — all from `lib/places.ts`: `placeTimesToday` puts the last 24 hours in the page's HTML, so search engines and the Markdown version have them, and `usePlaces` reads other ranges from `/api/places`. A dot's colour is its place on the scale under the rows, so that axis is the map's key. Under `FEW` (10) locations: a smaller map, closer in (`viewOf`), next to the table.
- `OverTime.jsx` — median, p90 and p99, or the median by region, or (delay jobs) how long the API call took; failures as bars on the same time axis. p90 and p99 start switched off when they'd press the median flat (`DWARFS`). Dragging sets the page's range (`lib/timeRange.ts`).
- The flat map is drawn by `lib/flatMap.ts`, shared by `RunReplay` and `PlaceTimes`. Logic checks: `pnpm test:places`.
- Data comes from adp-proxy through `lib/graphql.ts` (fixed, server-written queries only). `workersDelayRuns` and `workersDelayProbes` include failed runs: filter `runStatus:["Deployed"]` for timings.

### Live Updates
- `src/lib/liveUpdates.ts` — `followLive` opens `/v2/live?job=…` or `?type=…` at the API (server-sent events, no library) and keeps the "Live updates" text right
- `src/scripts/live-job-code.js` — individual job pages; subscribes to a single job; updates the figures at the top
- `src/scripts/live-status-code.js` — status page
- `src/scripts/live-delay-code.js` — delay listing page; handles multi-job updates including 1d/30d/90d median DOM cells
- Job data is stored in `globalThis.jobData` / `globalThis.jobStats`

### Listing Page Filter
All three listing pages (`delay.astro`, `perf.astro`, `ai.astro`) have an `<input id="job-filter">` handled by `src/scripts/job-filter.js`: inside each `[data-category]` section it hides job cards by id (ending in `grid`) and `[data-search]` rows whose text misses any word of the query. The query is kept in the address as `?q=`.

## Models (`models/cloudflare/` and `models/`)

- `job.ts` — `Job` interface: `jobName`, `internalJobName`, `lastRunTime/LengthMs/Status`, `currentRunTime/LengthMs/Status`, **`predictedDelayLengthMs`**, **`predictedRunStatus`**, `predictedRunTime`, `jobDescription`, `type`
- `quickstat.ts` — `QuickStats` interface for `/v1/quick/QuickAnalytics` response
- `location.ts` — `JobLocation` interface for per-job location status (`/v2/jobs/{name}/locations`)
- `locationinfo.ts` — `LocationInfo` interface for the full location metadata (`/v2/locations`): includes `iata`, `friendlyLocationName`, `region`, `provider`, `asn`, `pathToCf`, `cfLatency`, `coloId`, `enabled`, lat/lng, etc.
- `colo.ts` — `ColoInfo` interface for `/v2/colos`: `ID`, `IATA`, `cfRegionLB`, `cfRegionDO`, `cfRegionR2`, `niceName`, `country`, `lat`, `long`
- `overallanalytics.ts` — `OverallAnalytics` interface for `/v2/jobs/OverallAnalytics`
- `types.ts` — `Incident` (`target`, `active`, `startedAt`, `endedAt`, `currentValue`, `thresholdValue`), `StatusConfig`, `Job`

## API Endpoints Used

All requests go to `https://delay.cloudflare.chaika.me`. Key endpoints:
- `GET /v2/jobs/type/{type}` — job list (CloudflareDelay, Perf, ai)
- `GET /v2/jobs/{name}` — single job `{ data: Job }`
- `GET /v2/jobs/{name}/locations` — per-location status `{ data: JobLocation[] }`
- `GET /v2/jobs/{name}/analytics` — time-series analytics
- `GET /v2/jobs/{name}/erroranalytics` — error occurrences
- `GET /v2/jobs/{name}/locations/region/{region}/analytics` — regional analytics (NA/EU/AS/OC/SA)
- `GET /v2/jobs/analytics/type/{type}` — job-type-level analytics (for overview pages)
- `GET /v2/jobs/OverallAnalytics` — overall stats (wrapped in `{ data: ... }`)
- `GET /v2/incidents/type/CloudflareDelay` — active/historical incidents `{ data: Incident[] }`
- `GET /v1/quick/QuickAnalytics/{jobName}` — 1d/30d/90d median stats
- `GET /v1/quick/QuickAnalytics/type/{type}` — same, for a whole job type
- `GET /v2/locations` — all edge agent locations `{ data: LocationInfo[] }`
- `GET /v2/colos` — Cloudflare PoP data (response uses `results` key, not `data`)
- `GET /v2/jobs/worker/locations/{locationName}/analytics` — per-location time-series (used on `/locations` page)

## Deployment

- Deploys to Cloudflare Workers (not Pages) via `wrangler.toml`
- **`pnpm exec wrangler deploy` deploys whichever site was built last.** Google: `pnpm build:google && pnpm exec wrangler deploy`, AWS, Azure, Vercel and Fastly the same
  with `build:aws`, `build:azure`, `build:vercel` and `build:fastly`, then `pnpm build` to put `dist` back. A change to shared code needs all seven deploys
- **Bunny:** `pnpm build:bunny && pnpm deploy:bunny`. How that build differs, its edge rules, rollback and troubleshooting are in
  `README.md`. It has no edge cache, so `edgeCache()` keeps answers in the script's memory there
- Bindings: `AI` (Workers AI) and the `ADP_GRAPHQL_URL` var, both used only by
  `/api/compare*`. Reach them with `import { env } from "cloudflare:workers"` —
  `Astro.locals.runtime.env` was removed in Astro v6 / `@astrojs/cloudflare` v13
- **The `AI` binding has no local emulation**, so the Cloudflare vite plugin opens a remote
  proxy session for it. That makes `wrangler login` (or `CLOUDFLARE_API_TOKEN`) a
  prerequisite for `pnpm dev`, `pnpm build` *and* `astro check` — anything that constructs
  the vite server, not just deploys
- Build output goes to `./dist`, with the worker entrypoint at `./dist/_worker.js/index.js`

