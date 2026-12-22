import { useState, useEffect } from 'react';
import RouteGraph from './RouteGraphLazy';
import RangeOverview from './RangeOverview';
import RerouteList from './RerouteList';
import RerouteHours from './RerouteHours';
import RoutingMatrix from './RoutingMatrix';
import RoutingLive from './RoutingLive';
import { ROUTING_PLANS } from '../../lib/servedFrom';

const DAY = 24 * 60 * 60 * 1000;
const SNAP = 10 * 60 * 1000;

/** The served-from window for the page's range: the zoom range, else the last N, capped at 30 days by the API. */
function servedWindow(timeRange, customRange) {
  if (customRange) return { from: customRange.min, to: customRange.max };
  const to = Math.ceil(Date.now() / SNAP) * SNAP;
  return { from: to - timeRange, to };
}

function windowLabel(summary) {
  if (!summary) return '';
  const days = (summary.to - summary.from) / DAY;
  const span = days < 1.5 ? `Last ${Math.round(days * 24)} h` : `Last ${Math.round(days)} days`;
  return summary.clamped ? `${span} (capped: these sections read raw probe rows)` : span;
}

const RANGE_OPTIONS = [
  { value: 6 * 60 * 60 * 1000, short: '6h', label: 'Last 6 hours' },
  { value: 24 * 60 * 60 * 1000, short: '24h', label: 'Last 24 hours' },
  { value: 7 * DAY, short: '7d', label: 'Last 7 days' },
  { value: 30 * DAY, short: '30d', label: 'Last 30 days' },
  { value: 90 * DAY, short: '90d', label: 'Last 90 days' },
  { value: 365 * DAY, short: '1y', label: 'Last year' },
];
const DEFAULT_RANGE = 24 * 60 * 60 * 1000;

const REGIONS = [
  { code: 'na', name: 'North America', friendlyName: 'NA' },
  { code: 'sa', name: 'South America', friendlyName: 'SA' },
  { code: 'eu', name: 'Europe', friendlyName: 'EU' },
  { code: 'as', name: 'Asia Pacific', friendlyName: 'AS' },
  { code: 'oc', name: 'Oceania', friendlyName: 'OC' },
];

const segmentClass = (pressed) => `px-2.5 py-1 text-sm font-semibold whitespace-nowrap rounded-md ${pressed
  ? 'bg-[var(--accent-regular)] text-white'
  : 'hover:bg-[var(--surface-bg-hover)]'}`;
const segmentGroupClass = 'flex flex-wrap gap-0.5 p-0.5 rounded-lg border border-gray-200 dark:border-gray-700';

/** Per-region ISP notes, shown under the chart while that region is open. */
function RegionNote({ region, planKey, timeRange }) {
  const note = (text) => (
    <div className="mt-3 p-3 bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-sm">
      <p className="text-sm text-yellow-800 dark:text-yellow-200 m-0">{text}</p>
    </div>
  );
  if (planKey !== 'free') return null;
  if (region === 'eu') return note('Some European ISPs (ex: DTAG) sometimes route Cloudflare free traffic to the US due to peering issues. We test from datacenters connecting to Cloudflare via peering/IXPs to avoid this. This project measures Cloudflare\'s internal re-routing usually done for capacity reasons, not the complex routing decisions of Residential ISPs.');
  if (region === 'as' && timeRange < 31 * DAY) return note('Some Indian ISPs sometimes route Cloudflare free traffic to Europe due to peering issues. We test from datacenters connecting to Cloudflare via peering/IXPs to avoid this. This project measures Cloudflare\'s internal re-routing usually done for capacity reasons, not the complex routing decisions of Residential ISPs.');
  if (region === 'as') return note('Indian ISPs often route Cloudflare free traffic to Europe due to poor peering. One probe was affected until Sept 4, 2025 sending traffic to Europe, now switched. This Project measures CF internal rerouting, not ISP routing complexity. Asia Pacific tends to be one of the most complex regions for routing from ISPs.');
  return null;
}

const CloudflareRouting = ({ fullscreen = false }) => {
  const [planKey, setPlanKey] = useState('free');
  const [timeRange, setTimeRange] = useState(DEFAULT_RANGE);
  // Live mode (the last 15 minutes, refreshing); `?live` opens it directly.
  const [live, setLive] = useState(() => new URLSearchParams(window.location.search).has('live'));
  const [customRange, setCustomRange] = useState(null);
  const [customLabel, setCustomLabel] = useState(null);
  const [locationsByRegion, setLocationsByRegion] = useState({});
  const [showPercentage, setShowPercentage] = useState(true);
  const [region, setRegion] = useState('na');
  const [summary, setSummary] = useState(null);
  // 'loading' while a range's answer is on its way: every range change clears the old one at once,
  // so the sections show their loading state rather than the previous range's numbers.
  const [summaryState, setSummaryState] = useState('loading');
  const plan = ROUTING_PLANS.find((p) => p.key === planKey);
  const servedRange = servedWindow(timeRange, customRange);

  // Where each location was served from, for every plan, over the page's range.
  useEffect(() => {
    let alive = true;
    setSummary(null);
    setSummaryState('loading');
    fetch(`/api/routing-summary?from=${Math.round(servedRange.from)}&to=${Math.round(servedRange.to)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => { if (alive) { setSummary(body?.plans ? body : null); setSummaryState(body?.plans ? 'done' : 'failed'); } })
      .catch(() => { if (alive) { setSummary(null); setSummaryState('failed'); } });
    return () => { alive = false; };
  }, [servedRange.from, servedRange.to]);

  // Enabled testing locations per region, for the chart's caption and the reroute list.
  useEffect(() => {
    fetch('https://delay.cloudflare.chaika.me/v2/locations')
      .then((r) => r.json())
      .then((body) => {
        const grouped = {};
        for (const l of body.data.filter((x) => x.enabled)) (grouped[l.friendlyRegionName] ??= []).push(l.locationName);
        for (const k of Object.keys(grouped)) grouped[k].sort();
        setLocationsByRegion(grouped);
      })
      .catch((error) => console.error('Failed to fetch locations:', error));
  }, []);

  const setLiveMode = (on) => {
    setLive(on);
    const url = new URL(window.location.href);
    if (on) url.searchParams.set('live', ''); else url.searchParams.delete('live');
    window.history.replaceState(null, '', url.toString().replace('live=', 'live'));
  };

  const handleTimeRangeChange = (value) => {
    setLiveMode(false);
    setTimeRange(value);
    setCustomRange(null);
    setCustomLabel(null);
  };

  const handleZoom = (range) => {
    const monthDay = new Intl.DateTimeFormat('default', { month: 'short', day: 'numeric' });
    setTimeRange('custom');
    setCustomRange({ min: range.min, max: range.max });
    setCustomLabel(`${monthDay.format(new Date(range.min))} → ${monthDay.format(new Date(range.max))}`);
  };

  const activeRegion = REGIONS.find((r) => r.code === region);
  const regionLocations = locationsByRegion[activeRegion.friendlyName] ?? [];
  const allLocations = Object.values(locationsByRegion).flat().sort();

  return (
    <div className="w-full">
      <div className="sticky top-0 z-20 py-2 mb-6 flex flex-wrap items-center gap-x-4 gap-y-2 bg-[var(--gray-999)] border-b border-gray-100 dark:border-gray-800">
        <div className={segmentGroupClass} role="group" aria-label="Plan">
          {ROUTING_PLANS.map((p) => (
            <button key={p.key} type="button" aria-pressed={p.key === planKey} onClick={() => setPlanKey(p.key)} className={segmentClass(p.key === planKey)}>
              {p.label}
            </button>
          ))}
        </div>
        <div className={`${segmentGroupClass} sm:ml-auto`} role="group" aria-label="Time range">
          <button type="button" title="The last 15 minutes, updating every 30 seconds" aria-pressed={live}
            onClick={() => setLiveMode(true)} className={`${segmentClass(live)} inline-flex items-center gap-1.5`}>
            <span className={`inline-block h-2 w-2 rounded-full ${live ? 'bg-white animate-pulse' : 'bg-[var(--status-bad)]'}`} />Live
          </button>
          {RANGE_OPTIONS.map((o) => (
            <button key={o.value} type="button" title={o.label} aria-pressed={!live && timeRange === o.value}
              onClick={() => handleTimeRangeChange(o.value)} className={segmentClass(!live && timeRange === o.value)}>
              {o.short}
            </button>
          ))}
          {!live && summaryState === 'loading' && (
            <span className="px-2 py-1 text-sm text-gray animate-pulse" role="status">Loading…</span>
          )}
          {customLabel && !live && (
            <span className={`${segmentClass(true)} flex items-center gap-1.5`}>
              {customLabel}
              <button type="button" aria-label="Clear zoom" title="Back to the last 24 hours" onClick={() => handleTimeRangeChange(DEFAULT_RANGE)}
                className="leading-none opacity-80 hover:opacity-100">×</button>
            </span>
          )}
        </div>
      </div>

      {live ? <RoutingLive planKey={planKey} onSelect={setPlanKey} /> : (<>
      {/* Answer first, the same shape as Live: North America and Europe against their usual level. */}
      {summaryState === 'failed' ? (
        <p className="surface p-4 mb-8 text-sm" role="alert">Couldn't load this range. Try a shorter one, or reload in a minute.</p>
      ) : (
        <RangeOverview summary={summary} range={{ from: Math.round(servedRange.from), to: Math.round(servedRange.to) }} planKey={planKey} label={plan.label} onSelect={setPlanKey}
          when={windowLabel(summary).replace(/^Last/, 'over the last').replace(/ \(.*\)$/, '')} />
      )}

      {(summary?.plans?.[planKey] || summaryState === 'loading') && (
        <section className="surface p-4 mb-8" aria-label="Rerouted locations">
          <RerouteList
            loading={!summary}
            locations={allLocations}
            allPlans={summary?.plans}
            locationContinents={summary?.locationContinents}
            planKey={planKey}
            planLabel={plan.label}
            locationNames={summary?.locationNames}
            range={summary ? { from: summary.from, to: summary.to } : null}
            baseline={summary?.baseline?.[planKey]}
            baselineDays={summary?.baselineDays}
            showContinent
          />
        </section>
      )}

      <RerouteHours planKey={planKey} ready={summaryState !== 'loading'} />

      <section className="surface p-4 mb-8" aria-label="Routing over time">
        <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
          <h3 className="text-lg font-semibold m-0">{plan.label} requests over time, by where they were served</h3>
          <div className="flex items-center gap-1 text-sm" role="group" aria-label="Display">
            <button type="button" aria-pressed={showPercentage} onClick={() => setShowPercentage(true)} className={segmentClass(showPercentage)}>%</button>
            <button type="button" aria-pressed={!showPercentage} onClick={() => setShowPercentage(false)} className={segmentClass(!showPercentage)}>Count</button>
          </div>
        </div>
        <div className="flex gap-1 overflow-x-auto mb-1" role="tablist" aria-label="Probe region">
          {REGIONS.map((r) => (
            <button key={r.code} type="button" role="tab" aria-selected={r.code === region} onClick={() => setRegion(r.code)} className={segmentClass(r.code === region)}>
              {r.name}
            </button>
          ))}
        </div>
        {regionLocations.length > 0 && (
          <p className="text-xs text-gray mb-2 mt-1">{regionLocations.length} testing locations: <span className="font-mono">{regionLocations.join(', ')}</span></p>
        )}
        <RouteGraph
          ready={summaryState !== 'loading'}
          endpoint={`v2/jobs/${plan.job}/locations/region/${region}/requestRoutingRegionAnalytics`}
          label={`${plan.label} - Requests From ${activeRegion.name}`}
          height={fullscreen ? 600 : 'var(--monitor-chart-height)'}
          regionName={region}
          timeRange={timeRange}
          customRange={customRange}
          customLabel={customLabel}
          onTimeRangeChange={handleTimeRangeChange}
          onZoom={handleZoom}
          showPercentage={showPercentage}
        />
        <RegionNote region={region} planKey={planKey} timeRange={timeRange} />
      </section>

      {/* The deepest view: every location × plan, mostly routine, so folded away. */}
      <details className="mb-8">
        <summary className="surface p-4 cursor-pointer font-semibold">All locations · {windowLabel(summary) || 'loading…'}</summary>
        <div className="mt-3">
          <RoutingMatrix summary={summary} loading={summaryState === 'loading'} selected={planKey} onSelect={setPlanKey} />
        </div>
      </details>

      </>)}
    </div>
  );
};

export default CloudflareRouting;
