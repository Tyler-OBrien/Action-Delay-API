import { ROUTING_PLANS, REROUTE_KM, pct } from '../../lib/servedFrom';

const fmtMs = (ms) => (ms == null ? '—' : `+${Math.round(ms)} ms`);

/**
 * Every plan side by side: how much traffic stayed at each location's best PoP and
 * how much was sent more than REROUTE_KM farther. Clicking a row selects that plan.
 */
export default function PlanComparison({ stats, selected, onSelect, windowText }) {
  if (!stats?.length) return null;
  const byKey = new Map(stats.map((s) => [s.plan, s]));
  return (
    <section class="surface p-4 mb-8" aria-label="Plan comparison">
      <div class="flex items-baseline justify-between gap-2 flex-wrap mb-1">
        <h3 class="text-lg font-semibold m-0">How often each plan is rerouted</h3>
        <span class="text-xs text-gray">{windowText}</span>
      </div>
      <p class="text-sm text-gray mb-3">
        Judged per probe location against its nearest PoP: the closest city any plan served it from.
        Rerouted means served more than {REROUTE_KM.toLocaleString()} km farther away than that.
      </p>
      <div class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead>
            <tr class="text-left text-xs uppercase tracking-wide text-gray">
              <th class="py-1.5 pr-3 font-semibold">Plan</th>
              <th class="py-1.5 pr-3 font-semibold w-full">Where traffic went</th>
              <th class="py-1.5 pr-3 font-semibold text-right whitespace-nowrap">Nearest PoP</th>
              <th class="py-1.5 pr-3 font-semibold text-right">Rerouted</th>
              <th class="py-1.5 pr-3 font-semibold text-right whitespace-nowrap" title="Median extra latency of rerouted requests vs the location's nearest PoP">Cost</th>
              <th class="py-1.5 font-semibold text-right whitespace-nowrap">Split locations</th>
            </tr>
          </thead>
          <tbody>
            {ROUTING_PLANS.map((p) => {
              const s = byKey.get(p.key);
              if (!s) return null;
              const near = Math.max(0, 1 - s.bestShare - s.reroutedShare);
              const isSel = p.key === selected;
              return (
                <tr key={p.key} onClick={() => onSelect?.(p.key)}
                  class={`border-t border-gray-100 dark:border-gray-800 cursor-pointer ${isSel ? 'bg-[var(--surface-bg-hover)]' : 'hover:bg-[var(--surface-bg-hover)]'}`}
                  aria-selected={isSel}>
                  <td class={`py-2 pr-3 whitespace-nowrap ${isSel ? 'font-bold' : 'font-medium'}`}>{p.label}</td>
                  <td class="py-2 pr-3">
                    <div class="flex h-2.5 w-full min-w-24 overflow-hidden rounded-full bg-[var(--surface-bg-hover)]"
                      title={`Nearest PoP ${pct(s.bestShare)} · nearby ${pct(near)} · rerouted ${pct(s.reroutedShare)}`}>
                      <span style={{ width: `${s.bestShare * 100}%`, background: 'var(--status-good)' }} />
                      <span style={{ width: `${near * 100}%`, background: 'var(--status-elevated)', opacity: 0.6 }} />
                      <span style={{ width: `${s.reroutedShare * 100}%`, background: 'var(--status-bad)' }} />
                    </div>
                  </td>
                  <td class="py-2 pr-3 text-right tabular-nums">{pct(s.bestShare)}</td>
                  <td class={`py-2 pr-3 text-right tabular-nums ${s.reroutedShare >= 0.05 ? 'text-[var(--status-bad)] font-semibold' : ''}`}>{pct(s.reroutedShare)}</td>
                  <td class="py-2 pr-3 text-right tabular-nums whitespace-nowrap">{fmtMs(s.medianExtraMs)}</td>
                  <td class="py-2 text-right tabular-nums">{s.splitCount} / {s.locationCount}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div class="flex gap-4 flex-wrap text-xs text-gray mt-2" aria-hidden="true">
        <span><span class="inline-block w-2.5 h-2.5 rounded-sm mr-1 align-middle" style={{ background: 'var(--status-good)' }} />Nearest PoP</span>
        <span><span class="inline-block w-2.5 h-2.5 rounded-sm mr-1 align-middle" style={{ background: 'var(--status-elevated)', opacity: 0.6 }} />Nearby (within {REROUTE_KM} km)</span>
        <span><span class="inline-block w-2.5 h-2.5 rounded-sm mr-1 align-middle" style={{ background: 'var(--status-bad)' }} />Rerouted</span>
      </div>
    </section>
  );
}
