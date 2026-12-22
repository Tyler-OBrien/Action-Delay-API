import { useEffect, useRef, useState } from 'preact/hooks';
import { BASELINE_LABELS, ROUTING_PLANS, groupReroutes, panelPlansFor, pct, regionStatus } from '../../lib/servedFrom';
import RoutingMatrix from './RoutingMatrix';
import RoutingLegend, { ROUTING_COLOURS } from './RoutingLegend';
import RegionOverview from './RegionOverview';
import ServedFromPanel from './ServedFromPanel';

const POLL_MS = 15 * 1000;
/** Unusual rows shown per region before "Show N more". */
const ROWS_PER_SECTION = 5;
const CONTINENT_NAMES = { NA: 'North America', EU: 'Europe', AS: 'Asia', OC: 'Oceania', SA: 'South America', AF: 'Africa', ME: 'Middle East' };
const pad2 = (n) => String(n).padStart(2, '0');
const hhmm = (iso) => { const d = new Date(iso); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const pulse = 'bg-[var(--surface-bg-hover)] animate-pulse';

/** A minute's colour: mostly served from another continent, or at home. */
function minuteColour(m) {
  if (!m) return 'var(--surface-bg-hover)';
  return m.cross >= 0.2 ? ROUTING_COLOURS.other : ROUTING_COLOURS.home;
}

function MinuteStrip({ cells, minutes, class: cls = '' }) {
  return (
    <span class={`grid gap-px ${cls}`} style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}>
      {cells.map((m, i) => (
        <span key={i} class="h-3 rounded-[2px]" style={{ background: minuteColour(m) }}
          title={`${minutes[i] ? hhmm(minutes[i]) : ''} · ${m ? `${pct(m.cross)} another continent` : 'no data'}`} />
      ))}
    </span>
  );
}

/** Per minute, the mean other-continent share over a region's locations. */
function regionStrip(plan, continents, code, minutes) {
  const locs = Object.entries(plan.locations).filter(([loc]) => {
    const c = continents?.[loc];
    return code === 'other' ? !!c && c !== 'NA' && c !== 'EU' : c === code;
  }).map(([, l]) => l);
  return minutes.map((_, i) => {
    const cells = locs.map((l) => l.strip?.[i]).filter(Boolean);
    if (!cells.length) return null;
    return cells.reduce((a, c) => a + c.cross, 0) / cells.length;
  });
}

function ReroutedRow({ loc, l, home, name, minutes, planKey, range, baselineDays, dim = false }) {
  const id = `live-${loc}`;
  const m = l.movedTo;
  const cross = m?.continent && home && m.continent !== home;
  // No current streak: rerouted over the last few minutes but not in the newest one.
  const since = l.sinceStart ? '15+ min' : l.since ? `since ${hhmm(l.since)}` : 'ending';
  return (
    <details id={id} class={`border-t border-gray-100 dark:border-gray-800 ${dim ? 'opacity-70' : ''}`}>
      <summary class="cursor-pointer py-2 flex items-center gap-x-3 gap-y-1 flex-wrap list-none">
        <span class="font-mono font-bold w-12">{loc}</span>
        <span class="text-xs text-gray w-36 truncate hidden sm:inline">{name}</span>
        <MinuteStrip cells={l.strip} minutes={minutes} class="w-36" />
        {m && (
          <span class="text-sm">→ <span class="font-mono font-semibold">{m.iata}</span> {pct(m.share)}</span>
        )}
        {m?.extraMs != null && m.extraMs >= 1 && <span class="text-sm font-semibold tabular-nums text-[var(--status-bad)]">+{m.extraMs} ms</span>}
        {cross && (
          <span class="text-xs px-1.5 py-0.5 rounded-md bg-[var(--status-bad-bg)] text-[var(--status-bad)]">other continent · {CONTINENT_NAMES[m.continent] ?? m.continent}</span>
        )}
        <span class="text-xs text-gray">{since}</span>
        {l.baselineCross != null && l.baselineCross > 0.05 && (
          <span class="text-xs text-gray" title={`Share of this location's probes served from another continent at this time of day over the previous ${baselineDays ?? 7} days`}>usually {pct(l.baselineCross)}</span>
        )}
      </summary>
      <div class="pb-3">
        <ServedFromPanel detailsId={id} location={loc} plans={panelPlansFor(planKey)} range={range} labels={BASELINE_LABELS} />
      </div>
    </details>
  );
}

/**
 * Live mode: the last 15 minutes, refreshed every 15 seconds while the tab is visible.
 * Each minute's probes are written together when that run ends (~45-65 s in), so "now"
 * is the newest complete minute.
 */
export default function RoutingLive({ planKey, onSelect }) {
  // undefined until the first answer; a failed refresh keeps the last good snapshot.
  const [data, setData] = useState(undefined);
  const [expanded, setExpanded] = useState({});
  const [, setTick] = useState(0);
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    const load = () => fetch('/api/routing-live')
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => { if (alive.current) setData((old) => (body?.newest ? body : old ?? null)); })
      .catch(() => { if (alive.current) setData((old) => old ?? null); });
    load();
    const timer = setInterval(() => {
      setTick((t) => t + 1);
      if (document.visibilityState === 'visible') load();
    }, POLL_MS);
    const onVisible = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { alive.current = false; clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, []);

  if (data === null) return <p class="surface p-4 text-sm text-gray">Live data is unavailable right now.</p>;
  const row = (e, dim = false) => (
    <ReroutedRow key={e.location} loc={e.location} l={e.l} home={e.continent} name={data.locationNames?.[e.location]}
      minutes={data.minutes} planKey={planKey} range={range} baselineDays={data.baselineDays} dim={dim} />
  );
  const loading = data === undefined;
  const plan = data?.plans?.[planKey];
  const label = ROUTING_PLANS.find((p) => p.key === planKey)?.label ?? planKey;
  // Age from the end of the newest complete minute, which is when its last probe ran.
  const through = data?.newest ? Date.parse(data.newest) + 60000 : null;
  const ageSec = through ? Math.max(0, Math.round((Date.now() - through) / 1000)) : null;
  // New reroutes first (by region, newest streak first); locations that are rerouted all day
  // on this plan go in a collapsed group at the bottom.
  const entries = plan ? Object.entries(plan.locations).filter(([, l]) => l.rerouted).map(([loc, l]) => ({
    location: loc, l, continent: data.locationContinents?.[loc], off: l.off, cross: l.cross,
    extraMs: l.movedTo?.extraMs ?? null, since: l.since, sinceStart: l.sinceStart, usual: !!l.usual,
    excess: l.cross - (l.baselineCross ?? 0),
  })) : [];
  const groups = entries.length ? groupReroutes(entries) : null;
  // Probes with no known PoP are left out of every share, so say where that's a real part of the picture.
  const noColo = Object.entries(plan?.noColo ?? {}).sort((a, b) => b[1] - a[1]);
  const range = data?.minutes?.length ? { from: Date.parse(data.minutes[0]), to: Date.parse(data.newest) + 60000 } : null;

  const model = loading ? null : {
    plans: Object.keys(data.plans ?? {}),
    status: (key, code) => regionStatus(data.plans[key]?.locations ?? {}, data.locationContinents, code),
    dests: (code) => {
      const dests = {};
      for (const [loc, l] of Object.entries(plan?.locations ?? {})) {
        if (data.locationContinents?.[loc] === code && l.rerouted && l.movedTo?.iata) dests[l.movedTo.iata] = (dests[l.movedTo.iata] ?? 0) + 1;
      }
      return Object.entries(dests).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([iata]) => iata);
    },
    strip: (code) => ({ cells: regionStrip(plan, data.locationContinents, code, data.minutes), labels: data.minutes.map(hhmm) }),
  };

  return (
    <div>
      <div class="flex items-center gap-2 flex-wrap mb-3 text-sm">
        <span class="inline-flex items-center gap-1.5 font-semibold text-[var(--status-bad)]">
          <span class="relative flex h-2.5 w-2.5"><span class="absolute inline-flex h-full w-full rounded-full bg-[var(--status-bad)] opacity-60 animate-ping" /><span class="relative inline-flex h-2.5 w-2.5 rounded-full bg-[var(--status-bad)]" /></span>
          Live
        </span>
        <span class="text-gray">
          {loading ? 'Loading…' : `data through ${hhmm(new Date(through).toISOString())} (${ageSec < 90 ? `${ageSec} s ago` : `${Math.round(ageSec / 60)} min ago`}) · last 15 minutes · updates every 15 s`}
        </span>
      </div>

      {/* The answer first: is the selected plan sending more abroad than usual from North America / Europe? */}
      <RegionOverview model={model} planKey={planKey} label={label} onSelect={onSelect} live when="right now" />

      <section class="surface p-4 mb-8" aria-label="Rerouted right now">
        <div class="flex items-baseline justify-between gap-2 flex-wrap mb-2">
          <h3 class="text-lg font-semibold m-0">Sent to another continent right now · {label}</h3>
          <RoutingLegend />
        </div>
        {loading ? [0, 1, 2].map((i) => <div key={i} class={`h-9 my-1 rounded ${pulse}`} />)
          : !groups ? <p class="text-sm text-gray m-0 py-2">No location is being served from another continent on {label} right now.</p>
          : (
            <>
              {groups.sections.filter((s) => s.key !== 'other').map((s) => (
                <div key={s.key} class="mt-2">
                  <h4 class="text-xs uppercase tracking-wide text-gray font-semibold m-0 py-1">
                    {s.label}{s.rows.length > 0 && <span class="font-normal"> · {s.rows.length}</span>}
                  </h4>
                  {!s.rows.length
                    ? <p class="text-sm text-gray m-0 pb-1 border-t border-gray-100 dark:border-gray-800 pt-1.5">Nothing unusual.</p>
                    : (expanded[s.key] ? s.rows : s.rows.slice(0, ROWS_PER_SECTION)).map((e) => row(e))}
                  {s.rows.length > ROWS_PER_SECTION && (
                    <button type="button" class="text-sm mt-1" onClick={() => setExpanded({ ...expanded, [s.key]: !expanded[s.key] })}>
                      {expanded[s.key] ? 'Show fewer' : `Show ${s.rows.length - ROWS_PER_SECTION} more`}
                    </button>
                  )}
                </div>
              ))}
              {/* Outside North America and Europe: one line, since most of it is routine. */}
              {(() => {
                const other = groups.sections.find((s) => s.key === 'other');
                return other.rows.length > 0 && (
                  <details class="mt-3">
                    <summary class="cursor-pointer text-sm text-gray py-1">
                      Elsewhere · {other.rows.length} unusual: <span class="font-mono">{other.rows.map((e) => e.location).join(', ')}</span>
                    </summary>
                    {other.rows.map((e) => row(e))}
                  </details>
                );
              })()}
              {groups.usual.length > 0 && (
                <details class="mt-1">
                  <summary class="cursor-pointer text-sm text-gray py-1">Sent abroad about as much as usual ({groups.usual.length} locations)</summary>
                  {groups.usual.map((e) => row(e, true))}
                </details>
              )}
            </>
          )}
        {noColo.length > 0 && (
          <p class="text-sm text-gray m-0 mt-3" title="Probes that failed or whose PoP isn't known, over the last 5 minutes. They aren't counted in the shares above.">
            Probes failing or with no known PoP, not counted above:{' '}
            {noColo.map(([loc, share], i) => <span key={loc}>{i > 0 && ', '}<span class="font-mono">{loc}</span> {pct(share)}</span>)}
          </p>
        )}
      </section>

      {/* The deepest view, folded away (as on the range views). */}
      <details class="mb-8">
        <summary class="surface p-4 cursor-pointer font-semibold">All locations · last 5 min</summary>
        <div class="mt-3">
          <RoutingMatrix
            title="Where each location is served"
            loading={loading}
            summary={loading ? null : { plans: data.shares, locationContinents: data.locationContinents, locationNames: data.locationNames, from: range?.from, to: range?.to }}
            selected={planKey}
            onSelect={onSelect}
          />
        </div>
      </details>
    </div>
  );
}
