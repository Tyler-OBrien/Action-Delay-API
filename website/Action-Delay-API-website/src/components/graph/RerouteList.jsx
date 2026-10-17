import { cityColours, pct, rerouteRows } from '../../lib/servedFrom';
import ServedFromPanel from './ServedFromPanel';

/**
 * The selected plan's locations that were sent far from their nearest PoP (the
 * closest city any plan used): where the traffic went instead and what it cost. Each row
 * expands to the full "where requests were served" panel beside Enterprise.
 */
export default function RerouteList({ regionCode, locations, allPlans, planKey, planLabel, locationNames, range }) {
  if (!allPlans?.[planKey]) return null;
  const rows = rerouteRows(planKey, allPlans, locations ?? []);
  const panelPlans = planKey === 'enterprise' ? ['enterprise'] : [planKey, 'enterprise'];

  return (
    <div class="mt-4">
      <h4 class="text-sm font-semibold m-0 mb-2">Rerouted locations · {planLabel}</h4>
      {!rows.length && <p class="text-sm text-gray m-0">No location in this region was moved far from its nearest PoP in this range.</p>}
      {rows.map((r) => {
        const shares = allPlans[planKey][r.location];
        // Same order as the expanded panel (this plan's cities, largest first).
        const colour = cityColours(shares);
        const id = `reroute-${regionCode}-${r.location}`;
        return (
          <details key={r.location} id={id} class="border-t border-gray-100 dark:border-gray-800">
            <summary class="cursor-pointer py-2 flex items-center gap-x-3 gap-y-1 flex-wrap list-none">
              <span class="font-mono font-bold w-12">{r.location}</span>
              <span class="text-xs text-gray w-40 truncate hidden sm:inline">{locationNames?.[r.location] ?? ''}</span>
              <span class="flex h-2 w-28 overflow-hidden rounded-full bg-[var(--surface-bg-hover)]"
                title={shares.map((x) => `${x.iata === '?' ? 'unknown' : x.iata} ${pct(x.share)}`).join(' · ')}>
                {shares.map((x) => <span key={x.iata} style={{ width: `${x.share * 100}%`, background: colour(x.iata) }} />)}
              </span>
              <span class="text-sm">
                <span class="text-gray">nearest </span><span class="font-mono font-semibold">{r.best.iata}</span> {pct(r.atBest)}
                {r.movedTo && (
                  <span class="text-[var(--status-elevated)]"> → <span class="font-mono font-semibold">{r.movedTo.iata}</span> {pct(r.movedTo.share)}</span>
                )}
              </span>
              {r.extraMs != null && r.extraMs >= 1 && <span class="text-xs tabular-nums text-[var(--status-bad)]">+{r.extraMs} ms</span>}
              {r.extraKm != null && r.extraKm > 100 && <span class="text-xs tabular-nums text-gray">+{r.extraKm.toLocaleString()} km</span>}
            </summary>
            <div class="pb-3">
              <ServedFromPanel detailsId={id} location={r.location} plans={panelPlans} range={range} />
            </div>
          </details>
        );
      })}
    </div>
  );
}
