import { useState } from 'preact/hooks';
import { BASELINE_LABELS, ROUTING_PLANS, panelPlansFor, bestLatency, cellKind, cellSegments, pct } from '../../lib/servedFrom';
import ServedFromPanel from './ServedFromPanel';

const CONTINENTS = [
  ['NA', 'North America'], ['EU', 'Europe'], ['AS', 'Asia'], ['SA', 'South America'],
  ['OC', 'Oceania'], ['AF', 'Africa'], ['ME', 'Middle East'],
];
/** A location "moves" when some plan served less than this share within 20 ms of its best city. */
const MOVER_FAST_SHARE = 0.95;
const COLUMNS = `3.25rem repeat(${ROUTING_PLANS.length}, minmax(4.25rem, 1fr))`;

const KINDS = ['fast', 'slowSameContinent', 'otherContinent', 'unknown'];
const COLOURS = {
  fast: 'var(--status-good)',
  slowSameContinent: 'var(--status-elevated)',
  otherContinent: 'var(--status-bad)',
  unknown: 'var(--surface-bg-hover)',
};

function Cell({ shares, bestMs, home, selected, planLabel }) {
  if (!shares?.length) return <span class={`text-[11px] text-gray text-center ${selected ? 'bg-[var(--surface-bg-hover)] rounded' : ''}`}>—</span>;
  const seg = cellSegments(shares, bestMs, home);
  const top = shares[0];
  const topKind = cellKind(top, bestMs, home);
  const extra = (s) => (s.medianMs != null && bestMs != null && s.medianMs - bestMs >= 1 ? ` +${Math.round(s.medianMs - bestMs)} ms` : '');
  const title = `${planLabel}: ${shares.filter((s) => s.share >= 0.005).map((s) => `${s.iata === '?' ? 'unknown PoP' : s.iata} ${pct(s.share)}${extra(s)}${cellKind(s, bestMs, home) === 'otherContinent' ? ' (other continent)' : ''}`).join(' · ')}`;
  return (
    <span class={`flex flex-col gap-0.5 px-1 py-0.5 rounded ${selected ? 'bg-[var(--surface-bg-hover)]' : ''}`} title={title}>
      <span class="flex h-1.5 w-full overflow-hidden rounded-full bg-[var(--surface-bg-hover)]">
        {KINDS.map((k) => seg[k] > 0 && <span key={k} style={{ width: `${seg[k] * 100}%`, background: COLOURS[k] }} />)}
      </span>
      <span class={`text-[11px] leading-tight tabular-nums whitespace-nowrap ${topKind === 'otherContinent' ? 'text-[var(--status-bad)] font-semibold' : topKind === 'slowSameContinent' ? 'text-[var(--status-elevated)] font-semibold' : ''}`}>
        <span class="font-mono">{top.iata === '?' ? 'unknown' : top.iata}</span> {pct(top.share)}
      </span>
    </span>
  );
}

function HeaderRow({ name, selected, onSelect }) {
  return (
    <div class="grid items-end gap-x-1 pb-1 border-b border-gray-100 dark:border-gray-800" style={{ gridTemplateColumns: COLUMNS }}>
      <span class="text-xs font-semibold uppercase tracking-wide text-gray">{name}</span>
      {ROUTING_PLANS.map((p) => (
        <button key={p.key} type="button" onClick={() => onSelect?.(p.key)}
          class={`text-[11px] text-left px-1 hover:underline ${p.key === selected ? 'font-bold' : 'text-gray'}`}>{p.label}</button>
      ))}
    </div>
  );
}

/**
 * Every probe location against every plan: where Cloudflare served it, coloured by
 * within 20 ms of the location's best city / slower on the same continent / another continent. Defaults to the
 * locations that moved on some plan; each row expands to the full served-from panel.
 */
export default function RoutingMatrix({ summary, loading, selected, onSelect, title = 'Where each location is served' }) {
  const [showAll, setShowAll] = useState(false);

  if (loading) {
    return (
      <section class="surface p-4 mb-8" aria-label="Where each location is served" aria-busy="true">
        <h3 class="text-lg font-semibold m-0 mb-3">{title}</h3>
        <div class="stack gap-2">
          {Array.from({ length: 8 }, (_, i) => <div key={i} class="h-7 rounded bg-[var(--surface-bg-hover)] animate-pulse" />)}
        </div>
      </section>
    );
  }
  const plans = summary?.plans;
  if (!plans) return null;

  const continents = summary.locationContinents ?? {};
  const locations = [...new Set(Object.values(plans).flatMap((p) => Object.keys(p ?? {})))].sort();
  const rows = locations.map((loc) => {
    const bestMs = bestLatency(plans, loc);
    const home = continents[loc];
    // A location whose PoP can't be identified has nothing to say about moving.
    const moves = bestMs != null && ROUTING_PLANS.some((p) => plans[p.key]?.[loc] && cellSegments(plans[p.key][loc], bestMs, home).fast < MOVER_FAST_SHARE);
    return { loc, bestMs, home, moves };
  });
  const moverCount = rows.filter((r) => r.moves).length;
  const shown = showAll ? rows : rows.filter((r) => r.moves);
  // Two fixed stacks, split once by row count (continent order kept). CSS columns would
  // re-balance whenever a row expands and throw groups between the columns.
  const groups = CONTINENTS.map(([code, name]) => ({ code, name, group: shown.filter((r) => r.home === code) })).filter((g) => g.group.length);
  const weight = (g) => g.group.length + 1;
  const total = groups.reduce((n, g) => n + weight(g), 0);
  let split = groups.length, acc = 0, bestGap = Infinity;
  for (let i = 0; i <= groups.length; i++) {
    const gap = Math.abs(total - 2 * acc);
    if (gap < bestGap) { bestGap = gap; split = i; }
    if (i < groups.length) acc += weight(groups[i]);
  }
  const stacks = [groups.slice(0, split), groups.slice(split)];
  const panelPlans = panelPlansFor(selected);
  const range = { from: summary.from, to: summary.to };

  return (
    <section class="surface p-4 mb-8" aria-label="Where each location is served">
      <div class="flex items-center justify-between gap-2 flex-wrap mb-3">
        <h3 class="text-lg font-semibold m-0">{title}</h3>
        <div class="flex items-center gap-3 flex-wrap text-xs">
          {[['fast', 'Within 20 ms of best'], ['slowSameContinent', 'Slower, same continent'], ['otherContinent', 'Other continent']].map(([k, label]) => (
            <span key={k} class="flex items-center gap-1"><span class="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: COLOURS[k] }} />{label}</span>
          ))}
          <button type="button" aria-pressed={showAll} onClick={() => setShowAll(!showAll)}
            class={`px-2.5 py-0.5 rounded-full border font-semibold ${showAll
              ? 'bg-[var(--accent-regular)] border-[var(--accent-regular)] text-white'
              : 'border-[var(--surface-border)] bg-[var(--surface-bg)] hover:bg-[var(--surface-bg-hover)]'}`}>
            {showAll ? `Showing all ${rows.length}` : `${moverCount} that moved · show all ${rows.length}`}
          </button>
        </div>
      </div>
      {!shown.length && <p class="text-sm text-gray m-0">Every location stayed within 20 ms of its best city on every plan in this range.</p>}
      <div class="overflow-x-auto">
        <div class="min-w-[32rem] grid grid-cols-1 xl:grid-cols-2 gap-x-8 items-start">
          {stacks.map((stack, i) => (
            <div key={i}>
              {stack.map(({ code, name, group }) => (
                <div key={code} class="mb-4">
                  <HeaderRow name={name} selected={selected} onSelect={onSelect} />
                  {group.map((r) => {
                    const id = `matrix-${r.loc}`;
                    return (
                      <details key={r.loc} id={id} class="border-b border-gray-100 dark:border-gray-800">
                        <summary class="grid items-center gap-x-1 py-1 cursor-pointer list-none hover:bg-[var(--surface-bg-hover)]" style={{ gridTemplateColumns: COLUMNS }}
                          title={summary.locationNames?.[r.loc] ?? r.loc}>
                          <span class="font-mono font-bold text-sm">{r.loc}</span>
                          {ROUTING_PLANS.map((p) => (
                            <Cell key={p.key} shares={plans[p.key]?.[r.loc]} bestMs={r.bestMs} home={r.home} selected={p.key === selected} planLabel={p.label} />
                          ))}
                        </summary>
                        <div class="py-2">
                          <ServedFromPanel detailsId={id} location={r.loc} plans={panelPlans} range={range} labels={BASELINE_LABELS} />
                        </div>
                      </details>
                    );
                  })}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
