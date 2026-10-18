import { ROUTING_PLANS, pct } from '../../lib/servedFrom';

/** A grey bar in place of a value while the summary loads; same line height as the text. */
const Pending = ({ width = 'w-10' }) => <span class={`inline-block align-middle h-3 ${width} rounded bg-[var(--surface-bg-hover)] animate-pulse`} />;

const fmtMs = (ms) => (ms == null ? '—' : ms < 0.05 ? 'none' : `+${ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms`);

/**
 * Every plan side by side: how much traffic left its continent, and the latency that
 * not being served at the nearest PoP added per request on average. Clicking a row selects that plan.
 */
export default function PlanComparison({ stats, selected, onSelect, windowText, loading = false }) {
  if (!stats?.length && !loading) return null;
  const byKey = new Map((stats ?? []).map((s) => [s.plan, s]));
  return (
    <section class="surface p-4 mb-8" aria-label="Plan comparison">
      <div class="flex items-baseline justify-between gap-2 flex-wrap mb-1">
        <h3 class="text-lg font-semibold m-0">How often each plan leaves the continent</h3>
        <span class="text-xs text-gray">{windowText}</span>
      </div>
      <p class="text-sm text-gray mb-3">
        Share of requests Cloudflare served from another continent than the probe's, and the latency added
        versus each location's nearest PoP: on average and for the slowest 5% of requests.
      </p>
      <div class="overflow-x-auto">
        <table class="w-full text-sm">
          <thead>
            <tr class="text-left text-xs uppercase tracking-wide text-gray">
              <th class="py-1.5 pr-3 font-semibold">Plan</th>
              <th class="py-1.5 pr-3 font-semibold w-full">Where traffic went</th>
              <th class="py-1.5 pr-3 font-semibold text-right whitespace-nowrap">Another continent</th>
              <th class="py-1.5 pr-3 font-semibold text-right whitespace-nowrap" title="Average extra latency per request versus the location's nearest PoP, from each served city's median. Faster cities count as 0.">Avg added</th>
              <th class="py-1.5 font-semibold text-right whitespace-nowrap" title="The slowest 5% of requests, by the city they were served from: extra latency versus the nearest PoP">Worst 5%</th>
            </tr>
          </thead>
          <tbody>
            {ROUTING_PLANS.map((p) => {
              const s = byKey.get(p.key);
              const isSel = p.key === selected;
              if (!s) {
                if (!loading) return null;
                return (
                  <tr key={p.key} class="border-t border-gray-100 dark:border-gray-800">
                    <td class={`py-2 pr-3 whitespace-nowrap ${isSel ? 'font-bold' : 'font-medium'}`}>{p.label}</td>
                    <td class="py-2 pr-3"><div class="flex h-2.5 w-full min-w-24 overflow-hidden rounded-full bg-[var(--surface-bg-hover)] animate-pulse" /></td>
                    <td class="py-2 pr-3 text-right"><Pending /></td>
                    <td class="py-2 pr-3 text-right"><Pending width="w-12" /></td>
                    <td class="py-2 text-right"><Pending width="w-12" /></td>
                  </tr>
                );
              }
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
                  <td class={`py-2 pr-3 text-right tabular-nums ${s.crossShare >= 0.02 ? 'text-[var(--status-bad)] font-semibold' : ''}`}>{s.crossShare > 0 ? pct(s.crossShare) : '0%'}</td>
                  <td class="py-2 pr-3 text-right tabular-nums whitespace-nowrap">{fmtMs(s.avgAddedMs)}</td>
                  <td class="py-2 text-right tabular-nums whitespace-nowrap"
                    title={s.slowShare != null ? `${pct(s.slowShare)} of requests went somewhere 20+ ms slower than the nearest PoP` : undefined}>{fmtMs(s.p95AddedMs)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
