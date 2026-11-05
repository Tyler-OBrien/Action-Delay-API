import { useState } from 'preact/hooks';
import { BASELINE_LABELS, cityColours, judgeRerouteRows, panelPlansFor, pct, rerouteRows, usualShares } from '../../lib/servedFrom';
import ServedFromPanel from './ServedFromPanel';

const CONTINENT_NAMES = { NA: 'North America', EU: 'Europe', AS: 'Asia', OC: 'Oceania', SA: 'South America', AF: 'Africa', ME: 'Middle East' };

/** Rows shown per region before "Show N more": keeps the list short and its height predictable. */
const SHOWN_PER_SECTION = 4;

/**
 * The selected plan's locations whose requests were served from another continent, more than
 * they usually are (`baseline`: the days before the range): where they went and what it cost. North America and Europe lead; the rest,
 * and every location rerouted about as much as usual, are folded away. Each row expands to the
 * full "where requests were served" panel beside Enterprise.
 */
export default function RerouteList({ regionCode = 'all', locations, allPlans, locationContinents, planKey, planLabel, locationNames, range, baseline, baselineDays, loading = false, showContinent = false }) {
  const [expanded, setExpanded] = useState({});
  if (loading) {
    return (
      <div class="mt-4" aria-busy="true" style={{ minHeight: '17.5rem' }}>
        <h4 class="text-sm font-semibold m-0 mb-2">Sent to another continent · {planLabel}</h4>
        {[0, 1].map((i) => (
          <div key={i} class="border-t border-gray-100 dark:border-gray-800 py-2 flex items-center gap-3">
            <span class="h-5 w-12 rounded bg-[var(--surface-bg-hover)] animate-pulse" />
            <span class="h-2 w-28 rounded-full bg-[var(--surface-bg-hover)] animate-pulse" />
            <span class="h-4 w-40 rounded bg-[var(--surface-bg-hover)] animate-pulse" />
          </div>
        ))}
      </div>
    );
  }
  if (!allPlans?.[planKey]) return null;
  const rows = rerouteRows(planKey, allPlans, locations ?? [], locationContinents);
  const { sections, usual } = judgeRerouteRows(rows, usualShares(allPlans, locationContinents ?? {})[planKey] ?? {}, baseline, locationContinents ?? {});
  const panelPlans = panelPlansFor(planKey);

  const row = (r, dim = false) => {
    const shares = allPlans[planKey][r.location];
    // Same order as the expanded panel (this plan's cities, largest first).
    const colour = cityColours(shares);
    const id = `reroute-${regionCode}-${r.location}`;
    return (
      <details key={r.location} id={id} class={`border-t border-gray-100 dark:border-gray-800 ${dim ? 'opacity-70' : ''}`}>
        <summary class="cursor-pointer py-2 flex items-center gap-x-3 gap-y-1 flex-wrap list-none">
          <span class="font-mono font-bold w-12">{r.location}</span>
          {showContinent && <span class="text-xs text-gray w-6">{locationContinents?.[r.location] ?? ''}</span>}
          <span class="text-xs text-gray w-40 truncate hidden sm:inline">{locationNames?.[r.location] ?? ''}</span>
          <span class="flex h-2 w-28 overflow-hidden rounded-full bg-[var(--surface-bg-hover)]"
            title={shares.map((x) => `${x.iata === '?' ? 'unknown' : x.iata} ${pct(x.share)}`).join(' · ')}>
            {shares.map((x) => <span key={x.iata} style={{ width: `${x.share * 100}%`, background: colour(x.iata) }} />)}
          </span>
          <span class="text-sm">
            <span class="text-gray">closest </span><span class="font-mono font-semibold">{r.nearest.iata}</span> {pct(r.atNearest)}
            {r.movedTo && <> → <span class="font-mono font-semibold">{r.movedTo.iata}</span> {pct(r.movedTo.share)}</>}
          </span>
          {r.extraMs != null && r.extraMs >= 1 && (
            <span class="text-sm font-semibold tabular-nums text-[var(--status-bad)]">+{r.extraMs} ms</span>
          )}
          {r.crossContinent && (
            <span class="tag text-xs px-1.5 py-0.5 rounded-md bg-[var(--status-bad-bg)] text-[var(--status-bad)]">
              other continent · {CONTINENT_NAMES[r.movedTo?.continent] ?? r.movedTo?.continent}
            </span>
          )}
          {r.baseline && (
            <span class="text-xs text-gray tabular-nums" title={`Share of this location's probes served from another continent in this range, and over the ${baselineDays ?? 7} days before it`}>
              {pct(r.now.cross)} abroad · usually {pct(r.baseline.cross)}
            </span>
          )}
        </summary>
        <div class="pb-3">
          <ServedFromPanel detailsId={id} location={r.location} plans={panelPlans} range={range} labels={BASELINE_LABELS} />
        </div>
      </details>
    );
  };
  const more = (key, n) => n > SHOWN_PER_SECTION && (
    <button type="button" class="text-sm mt-1" onClick={() => setExpanded({ ...expanded, [key]: !expanded[key] })}>
      {expanded[key] ? 'Show fewer' : `Show ${n - SHOWN_PER_SECTION} more`}
    </button>
  );
  const shown = (key, list) => (expanded[key] ? list : list.slice(0, SHOWN_PER_SECTION));
  const elsewhere = sections.find((sec) => sec.key === 'other');

  return (
    <div class="mt-4">
      <div class="flex items-baseline justify-between gap-2 flex-wrap mb-2">
        <h4 class="text-sm font-semibold m-0">Sent to another continent · {planLabel}</h4>
        {baseline && <span class="text-xs text-gray">unusual vs each location's previous {baselineDays ?? 7} days</span>}
      </div>
      {!rows.length && <p class="text-sm text-gray m-0">No location was served from another continent in this range.</p>}
      {rows.length > 0 && sections.filter((sec) => sec.key !== 'other').map((sec) => (
        <div key={sec.key} class="mt-2">
          <h5 class="text-xs uppercase tracking-wide text-gray font-semibold m-0 py-1">
            {sec.label}{sec.rows.length > 0 && <span class="font-normal"> · {sec.rows.length}</span>}
          </h5>
          {!sec.rows.length && <p class="text-sm text-gray m-0 pb-1 border-t border-gray-100 dark:border-gray-800 pt-1.5">Nothing unusual left the continent.</p>}
          {shown(sec.key, sec.rows).map((r) => row(r))}
          {more(sec.key, sec.rows.length)}
        </div>
      ))}
      {elsewhere.rows.length > 0 && (
        <details class="mt-3">
          <summary class="cursor-pointer text-sm text-gray py-1">
            Elsewhere · {elsewhere.rows.length} unusual: <span class="font-mono">{elsewhere.rows.map((r) => r.location).join(', ')}</span>
          </summary>
          {elsewhere.rows.map((r) => row(r))}
        </details>
      )}
      {usual.length > 0 && (
        <details class="mt-1">
          <summary class="cursor-pointer text-sm text-gray py-1">Sent abroad about as much as usual ({usual.length} locations)</summary>
          {usual.map((r) => row(r, true))}
        </details>
      )}
    </div>
  );
}
