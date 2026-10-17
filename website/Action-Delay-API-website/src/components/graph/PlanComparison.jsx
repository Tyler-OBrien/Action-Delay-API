import { ROUTING_PLANS, pct } from '../../lib/servedFrom';

// Moves can land somewhere faster than the nearest PoP; that is no cost, not a negative one.
const fmtMs = (ms) => (ms == null ? '—' : ms < 1 ? 'none' : `+${Math.round(ms)} ms`);

/**
 * Every plan side by side: how much traffic left its continent, and the latency any
 * move away from a location's nearest PoP added. Clicking a row selects that plan.
 */
export default function PlanComparison({ stats, selected, onSelect, windowText }) {
  if (!stats?.length) return null;
  const byKey = new Map(stats.map((s) => [s.plan, s]));
  return (
    <section class="surface p-4 mb-8" aria-label="Plan comparison">
      <div class="flex items-baseline justify-between gap-2 flex-wrap mb-1">
        <h3 class="text-lg font-semibold m-0">How often each plan leaves the continent</h3>
        <span class="text-xs text-gray">{windowText}</span>
      </div>
      <p class="text-sm text-gray mb-3">
        Share of requests Cloudflare served from another continent than the probe's, and the latency added
        whenever a request wasn't served from its nearest PoP.
      </p>
      <div class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead>
            <tr class="text-left text-xs uppercase tracking-wide text-gray">
              <th class="py-1.5 pr-3 font-semibold">Plan</th>
              <th class="py-1.5 pr-3 font-semibold w-full">Where traffic went</th>
              <th class="py-1.5 pr-3 font-semibold text-right whitespace-nowrap">On continent</th>
              <th class="py-1.5 pr-3 font-semibold text-right whitespace-nowrap">Another continent</th>
              <th class="py-1.5 pr-3 font-semibold text-right whitespace-nowrap" title="Median latency added when a request wasn't served from the location's nearest PoP">Latency cost</th>
              <th class="py-1.5 font-semibold text-right whitespace-nowrap" title="Locations that sent at least 5% of their requests to another continent">Sent abroad</th>
            </tr>
          </thead>
          <tbody>
            {ROUTING_PLANS.map((p) => {
              const s = byKey.get(p.key);
              if (!s) return null;
              const isSel = p.key === selected;
              return (
                <tr key={p.key} onClick={() => onSelect?.(p.key)}
                  class={`border-t border-gray-100 dark:border-gray-800 cursor-pointer ${isSel ? 'bg-[var(--surface-bg-hover)]' : 'hover:bg-[var(--surface-bg-hover)]'}`}
                  aria-selected={isSel}>
                  <td class={`py-2 pr-3 whitespace-nowrap ${isSel ? 'font-bold' : 'font-medium'}`}>{p.label}</td>
                  <td class="py-2 pr-3">
                    <div class="flex h-2.5 w-full min-w-24 overflow-hidden rounded-full bg-[var(--surface-bg-hover)]"
                      title={`On continent ${pct(s.inContinentShare)} · another continent ${pct(s.crossShare)}`}>
                      <span style={{ width: `${s.inContinentShare * 100}%`, background: 'var(--status-good)' }} />
                      <span style={{ width: `${s.crossShare * 100}%`, background: 'var(--status-bad)' }} />
                    </div>
                  </td>
                  <td class="py-2 pr-3 text-right tabular-nums">{pct(s.inContinentShare)}</td>
                  <td class={`py-2 pr-3 text-right tabular-nums ${s.crossShare >= 0.02 ? 'text-[var(--status-bad)] font-semibold' : ''}`}>{s.crossShare > 0 ? pct(s.crossShare) : '0%'}</td>
                  <td class="py-2 pr-3 text-right tabular-nums whitespace-nowrap">{fmtMs(s.medianExtraMs)}</td>
                  <td class="py-2 text-right tabular-nums whitespace-nowrap">{s.abroadCount} / {s.locationCount}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
