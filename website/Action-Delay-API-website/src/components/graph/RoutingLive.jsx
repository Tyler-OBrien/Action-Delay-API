import { useEffect, useRef, useState } from 'preact/hooks';
import { BASELINE_LABELS, ROUTING_PLANS, groupReroutes, panelPlansFor, pct } from '../../lib/servedFrom';
import RoutingMatrix from './RoutingMatrix';
import ServedFromPanel from './ServedFromPanel';

const POLL_MS = 15 * 1000;
const CONTINENT_NAMES = { NA: 'North America', EU: 'Europe', AS: 'Asia', OC: 'Oceania', SA: 'South America', AF: 'Africa', ME: 'Middle East' };
const pad2 = (n) => String(n).padStart(2, '0');
const hhmm = (iso) => { const d = new Date(iso); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const pulse = 'bg-[var(--surface-bg-hover)] animate-pulse';

/** A minute's colour: another continent, slowed on the same continent, or fine. */
function minuteColour(m) {
  if (!m) return 'var(--surface-bg-hover)';
  if (m.cross >= 0.2) return 'var(--status-bad)';
  if (m.off >= 0.2) return 'var(--status-elevated)';
  return 'var(--status-good)';
}

function MinuteStrip({ cells, minutes, class: cls = '' }) {
  return (
    <span class={`grid gap-px ${cls}`} style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}>
      {cells.map((m, i) => (
        <span key={i} class="h-3 rounded-[2px]" style={{ background: minuteColour(m) }}
          title={`${minutes[i] ? hhmm(minutes[i]) : ''} · ${m ? `${pct(m.cross)} another continent, ${pct(m.off)} rerouted` : 'no data'}`} />
      ))}
    </span>
  );
}

/**
 * A plan's last 15 minutes as bars: height is the share of requests rerouted (fixed
 * 0-20% scale, so plans compare), red for the part on another continent.
 */
function TileStrip({ cells, minutes }) {
  const SCALE = 0.2;
  return (
    <span class="grid gap-px items-end h-6" style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}>
      {cells.map((m, i) => {
        const h = (v) => `${Math.min(1, v / SCALE) * 100}%`;
        return (
          <span key={i} class="h-full flex flex-col justify-end rounded-[2px] overflow-hidden bg-[var(--surface-bg-hover)]"
            title={`${minutes[i] ? hhmm(minutes[i]) : ''} · ${m ? `${pct(m.off)} rerouted, ${pct(m.cross)} another continent` : 'no data'}`}>
            {m && <span style={{ height: h(m.off - m.cross), background: 'var(--status-elevated)' }} />}
            {m && <span style={{ height: h(m.cross), background: 'var(--status-bad)' }} />}
          </span>
        );
      })}
    </span>
  );
}

/** One plan right now: off-continent share, rerouted locations, and the last 15 minutes. */
function PlanTile({ label, plan, minutes, selected, onClick, continents }) {
  const r = plan.recent;
  // Rerouted locations that aren't usually rerouted on this plan, with NA/EU called out.
  const rerouted = Object.entries(plan.locations).filter(([, l]) => l.rerouted);
  const unusual = rerouted.filter(([, l]) => !l.usual);
  const inRegion = (code) => unusual.filter(([loc]) => continents?.[loc] === code).length;
  const usual = rerouted.length - unusual.length;
  return (
    <button type="button" onClick={onClick} aria-pressed={selected}
      class={`surface p-3 text-left stack gap-1.5 ${selected ? 'outline outline-2 outline-[var(--accent-regular)]' : 'hover:bg-[var(--surface-bg-hover)]'}`}>
      <span class="text-sm font-semibold">{label}</span>
      <span class="flex items-baseline gap-1.5">
        <span class={`text-2xl font-bold tabular-nums ${r.cross >= 0.02 ? 'text-[var(--status-bad)]' : ''}`}>{r.cross > 0 && r.cross < 0.005 ? '<1%' : pct(r.cross)}</span>
        <span class="text-xs text-gray">another continent</span>
      </span>
      <span class="text-xs">
        <strong class={unusual.length ? 'text-[var(--status-elevated)]' : ''}>{unusual.length}</strong>
        <span class="text-gray"> unusual</span>
        {unusual.length > 0 && <span class="text-gray"> · NA {inRegion('NA')} · EU {inRegion('EU')}</span>}
        {usual > 0 && <span class="text-gray opacity-70"> + {usual} usual</span>}
      </span>
      <TileStrip cells={plan.minute} minutes={minutes} />
    </button>
  );
}

function ReroutedRow({ loc, l, home, name, minutes, planKey, range, dim = false }) {
  const id = `live-${loc}`;
  const m = l.movedTo;
  const cross = m?.continent && home && m.continent !== home;
  // No current streak: rerouted over the last few minutes but not in the newest one.
  const since = l.sinceStart ? '15+ min' : l.since ? `since ${hhmm(l.since)}` : 'easing off';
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
        {l.baselineOff != null && l.baselineOff > 0.1 && (
          <span class="text-xs text-gray" title="Share of this location's probes rerouted over the 24 h ending an hour ago">usually {pct(l.baselineOff)}</span>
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
  })) : [];
  const groups = entries.length ? groupReroutes(entries) : null;
  const range = data?.minutes?.length ? { from: Date.parse(data.minutes[0]), to: Date.parse(data.newest) + 60000 } : null;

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

      <div class="grid grid-cols-2 lg:grid-cols-3 2xl:grid-cols-6 gap-3 mb-8">
        {ROUTING_PLANS.map((p) => (loading || !data.plans[p.key]
          ? <div key={p.key} class={`surface h-[9.25rem] rounded-lg ${loading ? pulse : ''}`} />
          : <PlanTile key={p.key} label={p.label} plan={data.plans[p.key]} minutes={data.minutes} selected={p.key === planKey} onClick={() => onSelect(p.key)} continents={data.locationContinents} />))}
      </div>

      <section class="surface p-4 mb-8" aria-label="Rerouted right now">
        <div class="flex items-baseline justify-between gap-2 flex-wrap mb-2">
          <h3 class="text-lg font-semibold m-0">Rerouted right now · {label}</h3>
          <span class="flex items-center gap-3 text-xs">
            {[['var(--status-good)', 'Fine'], ['var(--status-elevated)', 'Slowed, same continent'], ['var(--status-bad)', 'Other continent']].map(([c, t]) => (
              <span key={t} class="flex items-center gap-1"><span class="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: c }} />{t}</span>
            ))}
          </span>
        </div>
        {loading ? [0, 1, 2].map((i) => <div key={i} class={`h-9 my-1 rounded ${pulse}`} />)
          : !groups ? <p class="text-sm text-gray m-0 py-2">No location is being rerouted on {label} right now.</p>
          : (
            <>
              {groups.sections.map((s) => (
                <div key={s.key} class="mt-2">
                  <h4 class="text-xs uppercase tracking-wide text-gray font-semibold m-0 py-1">
                    {s.label}{s.rows.length > 0 && <span class="font-normal"> · {s.rows.length}</span>}
                  </h4>
                  {!s.rows.length
                    ? <p class="text-sm text-gray m-0 pb-1 border-t border-gray-100 dark:border-gray-800 pt-1.5">Nothing unusual.</p>
                    : s.rows.map((e) => (
                      <ReroutedRow key={e.location} loc={e.location} l={e.l} home={e.continent} name={data.locationNames?.[e.location]}
                        minutes={data.minutes} planKey={planKey} range={range} />
                    ))}
                </div>
              ))}
              {groups.usual.length > 0 && (
                <details class="mt-3">
                  <summary class="cursor-pointer text-sm text-gray py-1">
                    Usually rerouted ({groups.usual.length}): <span class="font-mono">{groups.usual.map((e) => e.location).join(', ')}</span>
                  </summary>
                  {groups.usual.map((e) => (
                    <ReroutedRow key={e.location} loc={e.location} l={e.l} home={e.continent} name={data.locationNames?.[e.location]}
                      minutes={data.minutes} planKey={planKey} range={range} dim />
                  ))}
                </details>
              )}
            </>
          )}
      </section>

      <RoutingMatrix
        title="Where each location is served · last 5 min"
        loading={loading}
        summary={loading ? null : { plans: data.shares, locationContinents: data.locationContinents, locationNames: data.locationNames, from: range?.from, to: range?.to }}
        selected={planKey}
        onSelect={onSelect}
      />
    </div>
  );
}
