Compare verification
====================

Run from the website directory:

- `pnpm test:compare`: units, quantiles, measurement eligibility, cron cadence/exclusion, topic resolution, regional query construction, whole-window lifetime summaries, report counts, missing sources, partial days and summary failure.
- `pnpm test:compare:mutations`: disables one behavior at a time, requires each regression to fail, and restores files in `finally`. Run with no concurrent source edits.
- `pnpm test:compare:ui`: bundles the actual Preact components and checks interactions in a DOM fixture. Plotly calls and API responses are captured; this is not visual verification. It requires `esbuild` and `jsdom`. To keep the existing dependency store untouched, install these in a scratch directory and point `COMPARE_TEST_TOOLS` to it, for example:

  ```sh
  npm install --prefix /tmp/compare-test-tools esbuild jsdom
  COMPARE_TEST_TOOLS=/tmp/compare-test-tools pnpm test:compare:ui
  ```

- `pnpm probe:compare`: discovers current jobs and sources, validates every preset and CI metric view, checks unique labels/source IDs and topic access, and requires two populated series for each featured option. Outputs spread and movement without pinning volatile rankings. Optional `ADP_API_URL` and `ADP_GRAPHQL_URL` overrides.
- `REQUIRE_LIFETIME_SUMMARY=1 pnpm probe:compare`: deployment acceptance check requiring the new lifetime aggregate API. Without this flag the probe exercises the older proxy fallback and reports summary availability explicitly.
- `pnpm build`: normal authenticated Astro check and Cloudflare build.

The proxy must be released first. Its additive `websocketMonitoringSummary(from, to, source, closecode)` returns an exact median of reports, count, and latest report time per source. `websocketMonitoring(..., daily: true)` returns UTC daily buckets and supports the existing count field. Both apply the requested range to report timestamps; first/last daily buckets may cover partial days. Collection and existing queries are unchanged. Missing summary support retains the chart and displays "Lifetime summary unavailable"; no bucket-derived median is substituted.

Verification on September 5, 2026: logic, mutation, DOM interaction, JSX syntax, API/compare TypeScript checks, and the live preset probe passed. Proxy GraphQL/rewrite/config/observability tests and `go build ./...` passed. Four temporary query mutations were detected and restored. The live proxy has not yet been updated, so live lifetime summary acceptance remains pending deployment.

Environment limitations: the full Go test suite fails when an existing HTTP test opens a listener. Astro's authenticated build cannot open Wrangler's inspector on port 9229. Chrome also aborts during sandboxed launch. No deployment was attempted.

Remaining checks in an unrestricted environment: full Go suite, authenticated website build, strict live lifetime probe after proxy release, and desktop/mobile visual inspection in light/dark themes. Manually check focus-visible tooltips, long source labels, range and CI metric controls, chart-summary-table color correspondence, search, and manual/AI controls.


Caching & data access update
---------------------------

The second featured card now opens on the R2 Cache API/direct-read pair and switches to KV long/60-second TTL via Service. Both use seven days and require a complete discovered pair. Existing provider comparisons remain in their topics, alongside R2 access-method pairs for ENAM and EEUR. Regional/payload grouping retains all variant tokens except the varied axis.

Logic and DOM tests cover cache-pair ranking, cross-topic selection, missing-source fallback, and the KV/D1/R2 grouping regressions. The live probe now confirms that the deployed lifetime summary/daily API is available as well. The authenticated build is still blocked by the sandbox's inspector-listener restriction; desktop/mobile visual verification remains pending.

## Lifetimes

The table shows drops per connection per day, then the median, p90 and longest lifetime of the connections that ended, and how many did. The longest shows a provider's own limit (24 h at Bunny and Google, 2 h at Azure). It comes from `websocketMonitoring(maxPoints: 1)`, because `websocketMonitoringSummary` has no maximum; that field can split the window in two, so don't take a p99 from it.

No standard deviation: lifetimes pile up at the limits and have a very long tail, so it would describe a few extreme connections. The Spread column draws the 10th percentile, median, p90 and longest on a log scale instead.

**Drops each day** (`DropDays.jsx`) is the drops-per-day figure for every UTC day, from the same per-minute query. It needs whole days (`intervalMinutes` 1440), which every range in the menu gives; a zoomed or custom range leaves it out.

Direct (no CDN) has a handful of endings a month, so its lifetimes say nothing. `runLifetime` always asks for it too and returns its number of drops as `directDrops`, which the page puts in the text above the table. A comparison that names Direct itself gets it as a row.

## Source-grounded experiment comparisons (September 5, 2026)

This section supersedes the earlier name-derived regional/payload grouping notes.
`experiments.ts` records the 89 jobs in the supplied PerfConfig without credentials,
URLs or headers. Its provenance is that configuration plus the local performance
collectors and scripts. It is not a claim that historical deployments used the
same configuration. Backend placement remains explicit as configured, inferred
from endpoints, or unverified. Unlisted jobs retain readable labels and manual
access, but cannot enter an automatic comparison or ranking.

`experimentComparisons.ts` defines membership explicitly. Static delivery, edge
code, hosted applications, caching mechanisms, storage access, database queries,
and Durable Object writes are separate experiments. Query/result equivalence for
D1/Turso is unverified, so those comparisons are descriptive. Regional sweeps use
each job's own cohort and do not rank regions. Other comparisons filter to the
intersection of configured probe locations. GraphQL location values are uppercase;
location filters remain independent of selected dimensions for server digest merges.

Workers zone-plan variants link to `/routing/`; unspecified Workers plans mean
Enterprise. DNS and Cloudflare WebSocket sources use Free/Paid, with unlabelled
sources treated as Paid. These defaults do not change CI build-plan labels.

Result series and facts add optional `experiment` and `observationScope` fields;
performance presets add their experiment definitions. Configured coverage and
selected probe filters do not imply actual reporting coverage. Warmup failures
and missing observations can reduce that coverage. Request counts, network family,
cache configuration and preparation are visible in experiment details. The collector's
top-level performance metric stores per-run medians of successful measurements.

Source caveats: the local native Workers cache script's 10kb response is 10,240
bytes, versus 10,000-byte upload defaults/static fixtures. KV short TTL is 60 seconds.
The local R2 script checks cache-parameter presence; the fresh-upload read's
`cache=false` therefore does not establish bypass. No-keepalive is not proof of a
cold runtime. Known copy errors in config descriptions are not copied as facts.

Follow-up, intentionally outside this website change: expose binding durations
only after auditing each `x-adp-dur` timer's scope, cached headers and stored zeros.
Do not subtract these from probe timings and call the result network overhead.

Validation: registry, explicit membership, shared geography, uppercase GraphQL
filters, plan defaults, source traceability and sparse-source checks extend the
existing logic/mutation harness. DOM checks also cover experiment details, routing
links and source-summary/chart swatch correspondence. Run `pnpm test:compare`,
`pnpm test:compare:mutations`, `COMPARE_TEST_TOOLS=/tmp/compare-browser pnpm test:compare:ui`,
and `pnpm probe:compare`. The live probe covers 37 presets / 43 metric views and
five featured options. No proxy schema, collectors, routing page, or deployment
configuration changes are required.

Final verification for this pass: logic, DOM interaction (including swatches),
focused compare API TypeScript, and 48 temporary regression mutations passed.
The live probe passed all 37 presets / 43 metric views, with no empty comparison
and all five featured options populated by at least two series. The full Astro
build remains blocked by `listen EPERM 0.0.0.0:9229` in Wrangler's inspector.
Desktop/mobile/light/dark visual review remains outstanding; the DOM harness
captures Plotly calls and is not a visual browser test. No deployment or commit.


## Compact result cards

Presentation-only helpers in `presentation.ts` shorten source-card headings using
only the distinguishing metadata needed within the current selection. Full labels,
raw IDs, query semantics and color assignments remain unchanged. Established values
common to every source move into a collapsed Shared settings section. Empty and
unspecified rows are omitted; interpretation caveats remain in source details.
Probe locations describe effective comparison coverage, with broader job coverage
shown only when the comparison narrows it. Location counts expand to codes.

Logic and DOM checks cover shared settings, missing metadata, zero values, short
label uniqueness, normalized probe sets, narrowed coverage, disclosure state,
routing links and source/chart colors. This change does not require live data or
proxy changes. Desktop/mobile and light/dark visual review remains unverified in
the restricted environment; the DOM harness captures Plotly calls.


## Performance destination and shareable views

`/perf/` now hosts the explorer; `/compare/` permanently redirects there with its
query intact. Legacy `/perf/<jobName>` pages and `/api/compare` remain unchanged.
Navigation has one Performance entry.

`urlState.ts` owns `view`, `range` (hours), `metric`, `from`, `to`, `custom`, and
`history`. Defaults are omitted. Preset selections infer topic/service/breakdown.
Explicit intervals override rolling ranges. Custom JSON stores the applied spec,
not the AI prompt or draft inputs, and omits default median/point-limit values.
Exact preset matches use preset URLs. Custom decoded JSON is limited to 64 KiB
and restored specs pass the existing validator before fetching. Invalid state
falls back with a notice. Unknown unrelated params and fragments survive updates.

Applied changes push browser history; initial canonicalization, history-panel
changes and restoration replace it. Initial state loads before any API request.
Back/Forward restores controls and data without firing AI interpretation/narration.
Logic tests cover round trips, defaults, Unicode, invalid/oversized values and
route files. DOM tests cover initial deep links, lifetime history, retained foreign
params/fragments and Back/Forward. The full Astro build remains subject to the
sandbox's Wrangler inspector listener restriction; no deployment is performed.

## Featured defaults and Blacksmith (September 6, 2026)

(The page opens on "Cached file at each CDN" since December 30, 2026; see the end of this file. `view=featured-static-delivery` still works.)

Performance now opens on `featured-static-delivery`: Pages, Workers Assets, Bunny
Standard/High Volume CDN, Tigris public delivery, KV long/60-second TTL reads and
direct R2 binding reads. Worker-to-Assets binding and R2 Cache API reads remain
browsable but are not featured. `featured-hosted-applications` combines the four
US application tests with Workers/Python Workers on their nine shared US probes.
Both featured views are descriptive because cache paths or response workloads differ.
Existing preset IDs remain valid. Explicit old edge links now retain their view
parameter; the new delivery default omits it. WebSockets and CI remain featured.

The CI set includes the live `blacksmith` source as Blacksmith. Populated benchmark
sources with fewer than five plotted time points display Limited history, explicitly
not a count of individual benchmark runs. Existing insufficient-data safeguards apply.

Logic, DOM interaction/deep-link checks, focused TypeScript and live probing passed:
39 presets, 45 metric views, four featured options. The new featured views returned
all eight and six sources respectively. No rankings or live values were embedded in
editorial copy. No proxy changes, commits or deployment. Visual review remains
unverified in this restricted environment.


## More to explore navigation

`discovery.ts` resolves twelve curated preset/metric references and every available
preset into six browsing groups. Entries are deduplicated by preset and effective
metric; missing presets/unsupported shortcuts are omitted. Related links exclude
the active view and sort by group, source overlap, then editorial order. Search
includes friendly source names and metric shortcut text. No new workloads or
queries are defined here.

`PerfIndex.astro` lists every ready-made comparison and every test under one filter
(`job-filter.js`, kept in the address as `?q=`). It is server-rendered, so the links are
in the HTML. They use the existing URL serializer, have Astro prefetch disabled, and
preserve native modified clicks. An ordinary click changes the address and fires
`popstate`, which the explorer already follows, then focuses the result heading.

Logic checks cover all-preset discovery, twelve curated references, deduplication,
missing references, search text, and URL metric shortcuts. DOM checks cover the
explorer following the address.

## Benchmark methodology and source configurations

`benchmarks.ts` records owner-supplied CI configurations and reporting schedules:
paid Pages/Workers Builds and GitHub Actions every 30 minutes, free Workers Builds
every two hours, Blacksmith every six hours, and Containers every 30 minutes.
Free Workers Builds is not in the CI set: its builds fail and it has sent no results
since before July 2026. Its name and settings stay, so old links still work.
GitHub uses public-repository `ubuntu-latest`; Blacksmith uses
`blacksmith-4vcpu-ubuntu-2404`; Containers use `standard-2` with 1 vCPU, 6,144 MiB
RAM and 12,000 MB disk. GitHub Actions has no observed hardware example.

Shared collapsed methodology explains the local `yabs-serve` launcher and report
script, checked against `scripts/yabsingest/src/index.ts` in Action-Delay-API.
The launcher requests Geekbench 6 and 7 sequentially and skips iperf. Current
legacy score fields retain the first non-7 result, so historical versions are
not guaranteed and legacy Geekbench comparisons suppress winner language.
Flattened fio fields retain the first 4 KiB random mixed read/write test:
50/50 reads/writes, direct I/O, depth 64, two jobs and a 30-second runtime setting.
IOPS now uses its own unit and is available in the CI metric selector.

Startup is labelled Trigger to benchmark-script start: ingestion subtracts a
commit-subject timestamp from the script's start timestamp. Zero-valued chart
points are omitted because missing timing also produces zero. Nonzero historical
aggregates can still include zeros; the display explains this limitation. Above
the chart, a line says that paid Workers Builds waited for our own previous build from
mid-November to 30 December 2026: builds of one Worker run one at a time, and ours came
too often. It only shows when the chart covers that period.
YABS colo means ingestion location, not runner location. Performance experiment
fields are grouped into measured operation, preparation and configuration.

Logic, DOM interaction, focused TypeScript and live checks passed: 39 presets,
46 metric views and four featured options. All six CI sources populated IOPS;
startup populated five after omitting ambiguous container zeros. Full Astro build
was attempted but blocked by sandbox `listen EPERM` on inspector port 9229.
Real desktop/mobile and light/dark visual review remains unverified. No proxy
or collector changes, commits or deployment were performed for this pass.


## Compact summaries and Geekbench 7

Summary cards use tighter padding, equal row heights, one reserved status area,
short Details controls and shared coverage notes below the grid. WebSocket tables
and mobile summaries use matching compact spacing. Empty metadata remains omitted.

The YABS proxy config exposes `geekbench7single` and `geekbench7multi`. The website
catalog, CI selector, manual builder and narration support both, using score units
and higher-is-better direction. Geekbench 6 multi-core remains the default and
existing metric IDs/URLs are unchanged. Geekbench 7 selections round-trip through
minimal URL state. Zero scores remain missing; comparisons never rank across
versions or substitute results. Current GB6 columns retain their historical
storage meaning; the collapsed methodology includes a brief note about older scores.

Logic, DOM interaction, focused TypeScript and proxy GraphQL/rewrite tests passed.
The live probe covered 39 presets and 48 metric views: only the two new GB7 views
failed because the deployed proxy has not exposed their fields yet. All other
views passed. Full Astro build and listener-based Go tests were blocked by sandbox
port restrictions. Desktop/mobile visual review remains unverified.

The Linux amd64 proxy was built at `adp-proxy/dist/adp-proxy-linux-amd64`.
Deployment must include the updated `adp-proxy/config.yaml`; these metrics are
configured at runtime. No deployment or database/collector change was performed.

## Recorded errors

Performance, AI and delay comparisons with explicit job selections load
`/api/compare/errors` independently of latency. The route validates the comparison
and maps selected jobs to the existing error families, grouping only by job.
No error hashes, free-text descriptions or location dimensions are requested.
The count timeline requests a coarser interval to favor existing rollups; short
ranges may still use the proxy's aggregated raw-table path.

Totals retain first/last reporting periods. Successful empty responses show zero;
failed or incomplete queries show an unavailable message. Missing timeline periods
are zero-filled only after successful retrieval. Regional comparisons are labelled
Whole-job errors because these counts cover all probes. Counts are occurrences,
not failed-run counts or percentages. CI, WebSocket, unsupported mixed comparisons
and selections without explicit jobs omit the panel. Expansion is transient;
view/range changes cancel pending requests and ignore stale results.

Logic and focused TypeScript checks pass. The interaction harness covers totals,
collapsed timelines, independent failures, stale responses and existing navigation.
Seven-day live requests for performance, delay and a discovered AI job succeeded
using m30 rollups. Full Astro build was blocked by the sandbox inspector listener;
real desktop/mobile visual review remains unverified. No proxy, ingestion,
database, deployment or commit changes were made for this feature.

## WebSocket connection endings

`/api/compare/endings` validates lifetime specs and uses existing GraphQL queries.
Counts select source, closecode and count from the aggregate time-series endpoint;
all returned periods contribute to totals. Percentages use the same per-source
counts. Empty and blank codes share No close code, with original values retained;
additional codes remain visible. Category selection queries the existing filtered
whole-window lifetime summary, never an average of daily medians. An existing
close-code filter is intersected with the selected category.

The independent panel provides desktop tables and compact mobile rows. Category
buttons are keyboard accessible; durations expose raw milliseconds on focus/hover.
Only one detail is open at a time. Selection is transient and resets with the spec;
requests are cancelled/ignored on changes. Loading, failed and empty responses
remain separate. CI and the primary lifetime presentation are unchanged.

Logic and TypeScript checks pass. Live 30-day counts for Bunny, Cloudflare and
Cloudflare Free matched filtered summary counts for all three reported categories.
Interaction checks cover expansion, URL stability, independent failure and stale
requests. The full build remains blocked by the sandbox inspector listener.
Desktop/mobile visual inspection remains unverified. No proxy, ingestion,
database, deployment or commit changes were made.

## Performance visual polish and browser fixture

Featured navigation and shared sections use tighter spacing. Supporting measurement
copy is collapsed without changing descriptions or comparison defaults. Summary
cards use subgrid where supported to align headings, values, status and Details
within each row; the existing stretch layout remains the fallback.

Charts retain their mounted element during loading, resize through ResizeObserver,
and use 320px height on mobile versus 480px on desktop. Compact charts put their
legend below the plot, with keyboard-accessible trace toggles. Shared tooltip
content is portalled outside scroll containers, clamped to the viewport, available
on hover/focus and dismissible with Escape. Independent panels derive their initial
colors from chart source order before the main request arrives.

`compare-fixture.mjs` supplies shared deterministic data to DOM and browser checks.
`test:compare:visual` builds the real components, Plotly and project styles, then
uses Playwright request interception instead of a local web server. It captures
375/768/1440px light/dark views, long names, empty/failed/loading states, CI limited
history, extra WebSocket codes, tooltips and expanded sections. Screenshots require
human inspection; DOM tests are not a substitute. Output defaults to
`/tmp/performance-visual` (override with `COMPARE_VISUAL_OUTPUT`).

To run with an isolated tools installation and installed Chrome on macOS:

```sh
npm install --prefix /tmp/compare-browser --cache /tmp/compare-npm-cache esbuild jsdom playwright
COMPARE_TEST_TOOLS=/tmp/compare-browser COMPARE_BROWSER_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' pnpm test:compare:visual
```

Omit `COMPARE_BROWSER_PATH` to use Playwright's installed Chromium. Build just the
standalone fixture with `COMPARE_TEST_TOOLS=/tmp/compare-browser pnpm test:compare:visual --build-only`.

Logic, DOM interaction, focused TypeScript and representative live latency/error/
WebSocket requests passed. Fixture compilation passed. Chrome aborted at launch
in this sandbox; no screenshots were captured or visually accepted. The full
Astro build again failed on inspector listener port 9229. Real visual acceptance
remains incomplete. No API, proxy, ingestion, database, CI content or deployment
changes were made.

## Errors by location (replaces whole-job totals)

The old automatic totals request and helper have been removed. Performance-only
comparisons now show a collapsed Errors by location disclosure. Opening it loads
one selected service, preserving its applicable probe filters and time range.
Service order follows the comparison. Heatmap rows sort by total errors then probe
name; only locations with recorded occurrences appear. Missing periods are filled
with zero only after a successful query. Cells show period/count details on hover
or keyboard focus; an expandable count table is also available. Selecting a probe
requests a separate `perfLocations` latency chart using the original range and op.
Changes reset selections and ignore/cancel stale requests. CI, WebSockets, AI and
delay comparisons do not show this panel.

`apiErrorsPerf` now exposes `location_name` in proxy config and website metadata.
The repository DDL includes it in both rollups' grouping and sorting keys. Queries
select count and location only, never error hashes. API responses must identify
m30/h12; raw responses are refused. Ranges below four hours receive an explicit
range message rather than a raw-table fallback. Empty results and unavailable
queries are distinct.

Logic, TypeScript and DOM interaction checks passed, including lazy fetch, service
selection, filters, zero-fill, partial periods, independent failures, stale requests
and latency drilldown. Proxy GraphQL/rewrite tests passed for both rollups. The
standalone visual fixture compiled. Full Astro build remains blocked by the
sandbox inspector listener; real visual review remains incomplete.

Live introspection still lacks `ApiErrorsPerfPoint.locationName`, so deployed
rollup validation is pending the proxy config update. Do not treat the unavailable
response as zero errors. After deployment, verify a location-filtered query returns
m30/h12 and check its totals before accepting the live feature. No raw fallback,
database migration or ingestion change was made. The linux/amd64 binary was built
at `adp-proxy/dist/adp-proxy-linux-amd64`; deploy the updated `config.yaml` with it.

## Cards, p90, axes and the list (December 30, 2026)

- **Six cards** (`STORIES`): cached files, hosted applications, object storage, databases and KV, WebSocket drops, CI runners. A card's menu, next to the time range,
  has every ready-made comparison of its `topics` (since December 31, 2026), `presets` first, in two parts: between providers and within one provider. So a new comparison
  is in a menu by itself, and `test:compare` fails if a test we run is in no comparison. Only the Fastly KV write is left out on purpose. The first card's comparison, `perf-static-cdns`, is the default view and has no `view` in its address.
- **p90** (`p90.ts`) comes from a second query for the same comparison with `maxPoints: 8`, about one point a day over a week, and shows the
  middle one. The chart's own points can't give it: each is already a median, and for a test that runs every half hour a point is one run.
  Asking for one point for the whole range doesn't work either, because the proxy can split it in two. If the query fails, the column stays away.
- **Axes** start at 0 with round steps (`roundTicks`); a log axis gets 1 s, 10 s, 1 min (`logTicks`). The chart has no legend where the
  table right above it already shows the colors; the lifetimes and error charts keep theirs.
- **The list** is grouped by `TOPICS`. How long changes take is on `/delay/#comparisons` instead (`delayComparisons`, main site only), built from our own
  lists of jobs so that page needs no extra request. `probe:compare` checks that each of those links exists.
- **Counts per day** (`perDay` in `catalog.ts`): lost pings and ended connections are too rare for the usual points of an hour or two, where the typical
  value was 0.00 for everyone. `gql.ts` asks for at most one point a day and shows the average minute times 1,440, so a day at one location.
  A range under three days has no complete day in it and keeps short points. Failed connections have no menu entry: nearly always 0.
- **Changed measurements**: `changeNote` (`experiments.ts`) puts a line above the chart, and on the test's own page, while the range reaches back before the change.
  Bunny Database is the first: until 31 December 2026, 03:05 UTC, its warm-up only reached the script, not the database.
- **Every database · US East** and **Writing 10 kB on Cloudflare** are `descriptive`: same locations, but different queries or products, so no ranking.
- **Tigris**: its first bucket has no fixed place, so each comparison with it names the one or two locations where it and the other buckets are both measured.
  The one in US East (since December 31, 2026) stays in Ashburn and is measured like the others there.
- Detailed statistics no longer has the change from the first to the last point: two single points say nothing about a trend.
