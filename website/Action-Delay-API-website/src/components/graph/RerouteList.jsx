import { BASELINE_LABELS, REROUTE_SECTIONS, cityColours, panelPlansFor, pct, rerouteRows } from '../../lib/servedFrom';
import ServedFromPanel from './ServedFromPanel';

const CONTINENT_NAMES = { NA: 'North America', EU: 'Europe', AS: 'Asia', OC: 'Oceania', SA: 'South America', AF: 'Africa', ME: 'Middle East' };

/**
 * The selected plan's locations whose requests were sent somewhere slow (or off the
 * continent) instead of their nearest PoP: where they went and what it cost. Each row
 * expands to the full "where requests were served" panel beside Enterprise.
 */
export default function RerouteList({ regionCode = 'all', locations, allPlans, locationContinents, planKey, planLabel, locationNames, range, loading = false, showContinent = false }) {
  if (loading) {
    return (
      <div class="mt-4" aria-busy="true">
        <h4 class="text-sm font-semibold m-0 mb-2">Rerouted locations · {planLabel}</h4>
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
  const panelPlans = panelPlansFor(planKey);
  // North America and Europe first, each worst-first, then everything else.
  const sectionOf = (loc) => { const c = locationContinents?.[loc]; return c === 'NA' || c === 'EU' ? c : 'other'; };

  return (
    <div class="mt-4">
      <h4 class="text-sm font-semibold m-0 mb-2">Rerouted locations · {planLabel}</h4>
      {!rows.length && <p class="text-sm text-gray m-0">No location was slowed by rerouting in this range.</p>}
      {REROUTE_SECTIONS.map((section) => {
        const inSection = rows.filter((r) => sectionOf(r.location) === section.key);
        if (!rows.length) return null;
        return (
          <div key={section.key} class="mt-2">
            <h5 class="text-xs uppercase tracking-wide text-gray font-semibold m-0 py-1">
              {section.label}{inSection.length > 0 && <span class="font-normal"> · {inSection.length}</span>}
            </h5>
            {!inSection.length && <p class="text-sm text-gray m-0 pb-1 border-t border-gray-100 dark:border-gray-800 pt-1.5">No rerouted locations.</p>}
            {inSection.map((r) => {
        const shares = allPlans[planKey][r.location];
        // Same order as the expanded panel (this plan's cities, largest first).
        const colour = cityColours(shares);
        const id = `reroute-${regionCode}-${r.location}`;
        return (
          <details key={r.location} id={id} class="border-t border-gray-100 dark:border-gray-800">
            <summary class="cursor-pointer py-2 flex items-center gap-x-3 gap-y-1 flex-wrap list-none">
              <span class="font-mono font-bold w-12">{r.location}</span>
              {showContinent && <span class="text-xs text-gray w-6">{locationContinents?.[r.location] ?? ''}</span>}
              <span class="text-xs text-gray w-40 truncate hidden sm:inline">{locationNames?.[r.location] ?? ''}</span>
              <span class="flex h-2 w-28 overflow-hidden rounded-full bg-[var(--surface-bg-hover)]"
                title={shares.map((x) => `${x.iata === '?' ? 'unknown' : x.iata} ${pct(x.share)}`).join(' · ')}>
                {shares.map((x) => <span key={x.iata} style={{ width: `${x.share * 100}%`, background: colour(x.iata) }} />)}
              </span>
              <span class="text-sm">
                <span class="text-gray">nearest </span><span class="font-mono font-semibold">{r.nearest.iata}</span> {pct(r.atNearest)}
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
            </summary>
            <div class="pb-3">
              <ServedFromPanel detailsId={id} location={r.location} plans={panelPlans} range={range} labels={BASELINE_LABELS} />
            </div>
          </details>
        );
            })}
          </div>
        );
      })}
    </div>
  );
}
