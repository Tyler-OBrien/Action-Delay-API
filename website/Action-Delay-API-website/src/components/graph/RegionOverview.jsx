import { ROUTING_PLANS, pct } from '../../lib/servedFrom';
import { ROUTING_COLOURS } from './RoutingLegend';

const pulse = 'bg-[var(--surface-bg-hover)] animate-pulse';
/** pct, but a true zero reads 0% rather than <1%. */
export const share = (v) => (v === 0 ? '0%' : pct(v));

const VERDICT_STYLE = {
  normal: ['Normal', 'bg-[var(--status-good-bg)] text-[var(--status-good)]'],
  elevated: ['Elevated', 'bg-[var(--status-elevated-bg)] text-[var(--status-elevated)]'],
  high: ['High', 'bg-[var(--status-bad-bg)] text-[var(--status-bad)]'],
};
const SHORT_PLAN = { free: 'Free', pro: 'Pro', business: 'Biz', enterprise: 'Ent', argo: 'Argo', spectrum: 'Spec' };
const REGIONS = [['NA', 'North America'], ['EU', 'Europe']];

export function VerdictChip({ verdict }) {
  const [text, cls] = VERDICT_STYLE[verdict];
  return <span class={`text-xs font-semibold px-1.5 py-0.5 rounded-md ${cls}`}>{text}</span>;
}

/** Bars over time: height is the share served from another continent (0-20%, or the peak if higher). */
function TileStrip({ cells, labels }) {
  if (!cells) return <span class={`block h-6 rounded-[2px] ${pulse}`} />;
  const scale = Math.max(0.2, ...cells.filter((v) => v != null));
  return (
    <span class="grid gap-px items-end h-6" style={{ gridTemplateColumns: `repeat(${Math.max(1, cells.length)}, minmax(0, 1fr))` }}>
      {cells.map((v, i) => (
        <span key={i} class="h-full flex flex-col justify-end rounded-[2px] overflow-hidden bg-[var(--surface-bg-hover)]"
          title={`${labels?.[i] ?? ''} · ${v != null ? `${pct(v)} another continent` : 'no data'}`}>
          {v != null && <span style={{ height: `${Math.min(1, v / scale) * 100}%`, background: ROUTING_COLOURS.other }} />}
        </span>
      ))}
    </span>
  );
}

function RegionCard({ code, title, model, planKey, onSelect, live }) {
  const st = model.status(planKey, code);
  const top = model.dests(code);
  const strip = model.strip(code);
  return (
    <section class="surface p-4 stack gap-2" aria-label={`${title} ${live ? 'right now' : 'in this range'}`}>
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-base font-semibold m-0">{title}</h2>
        <VerdictChip verdict={st.verdict} />
      </div>
      <p class="m-0">
        <span class="text-2xl font-bold tabular-nums">{share(st.now)}</span>
        <span class="text-sm text-gray"> to another continent{live ? ' now' : ''}{st.usual != null && <> · usually {share(st.usual)}</>}</span>
      </p>
      <p class="m-0 text-xs text-gray">
        {top.length > 0 ? <>Mostly → <span class="font-mono">{top.join(', ')}</span></>
          : st.now > 0 ? 'A few stray probes; no location was sent abroad for long.'
          : 'Nothing served from another continent.'}
      </p>
      <TileStrip cells={strip?.cells} labels={strip?.labels} />
      <div class="flex gap-x-3 gap-y-1 flex-wrap text-xs" aria-label="Every plan in this region">
        {ROUTING_PLANS.filter((p) => model.plans.includes(p.key)).map((p) => {
          const ps = model.status(p.key, code);
          const tone = ps.verdict === 'high' ? 'text-[var(--status-bad)]' : ps.verdict === 'elevated' ? 'text-[var(--status-elevated)]' : 'text-gray';
          return (
            <button key={p.key} type="button" onClick={() => onSelect(p.key)} title={`${p.label}: ${pct(ps.now)} to another continent${ps.usual != null ? `, usually ${pct(ps.usual)}` : ''}`}
              class={`min-h-6 min-w-6 tabular-nums hover:underline ${p.key === planKey ? 'font-bold text-[var(--text-strong,inherit)]' : tone}`}>
              {SHORT_PLAN[p.key]} {share(ps.now)}
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** "Free is sending about 3x its usual share to another continent from North America (6% vs 2%)..." */
function headline(model, planKey, label, live, when) {
  const regions = REGIONS.map(([code, name]) => ({ name, ...model.status(planKey, code) }));
  const up = regions.filter((r) => r.verdict !== 'normal');
  const ratio = (r) => (r.usual && r.usual >= 0.01 ? `about ${(r.now / r.usual).toFixed(1).replace(/\.0$/, '')}× its usual share` : 'far more than usual');
  const parts = up.map((r, i) => (
    <span key={r.name}>{i > 0 && ' and '}<strong>{r.name}</strong> ({pct(r.now)} vs {pct(r.usual ?? 0)})</span>
  ));
  const ent = planKey !== 'enterprise' && model.plans.includes('enterprise')
    ? REGIONS.map(([code, name]) => ({ name, ...model.status('enterprise', code) }))
    : null;
  const entUp = ent?.filter((r) => r.verdict !== 'normal') ?? [];
  return (
    <>
      {up.length
        ? <><strong>{label}</strong> {live ? 'is sending' : 'sent'} <strong class="text-[var(--status-bad)]">{ratio(up[0])}</strong> to another continent from {parts}{when ? ` ${when}` : ''}.</>
        : <><strong>{label}</strong>: nothing unusual {live ? 'is leaving' : 'left'} North America or Europe {when}.</>}
      {ent && <span class="text-gray"> {entUp.length ? `Enterprise ${live ? 'is' : 'was'} also sending more abroad from ${entUp.map((r) => r.name).join(' and ')}.` : 'Enterprise is normal.'}</span>}
    </>
  );
}

/**
 * The answer first, on Live and the range views alike: one sentence, a card each for North
 * America and Europe (share served from another continent against its usual level, where it
 * went, bars over time, every plan's share), and one line for everywhere else.
 *
 * `model` (null while loading) abstracts over the two data sources:
 *   plans: plan keys with data · status(plan, 'NA'|'EU'|'other') -> regionStatus result
 *   dests(code) -> top other-continent cities for the selected plan
 *   strip(code) -> { cells: share|null per bucket, labels } for the selected plan, or null while it loads
 * `children` go under the "Elsewhere" line.
 */
export default function RegionOverview({ model, planKey, label, onSelect, live = false, when = '', children }) {
  const loading = !model || !model.plans.includes(planKey);
  return (
    <>
      {/* Fixed minimum heights match the loaded content, so nothing jumps when data arrives. */}
      <p class="text-base mb-4 mt-0 min-h-12 md:min-h-6">{loading ? <span class={`block h-5 w-3/4 rounded ${pulse}`} /> : headline(model, planKey, label, live, when)}</p>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
        {loading
          ? [0, 1].map((i) => <div key={i} class={`surface rounded-lg h-[13.375rem] md:h-[11.125rem] ${pulse}`} />)
          : REGIONS.map(([code, title]) => (
            <RegionCard key={code} code={code} title={title} model={model} planKey={planKey} onSelect={onSelect} live={live} />
          ))}
      </div>
      <div class="text-sm text-gray mb-8 stack gap-1">
        <p class="m-0 min-h-5">
          {!loading && (() => {
            const o = model.status(planKey, 'other');
            return <>Elsewhere: {share(o.now)} to another continent{live ? ' now' : ''}{o.usual != null && <> · usually {share(o.usual)}</>} <VerdictChip verdict={o.verdict} /></>;
          })()}
        </p>
        {children}
      </div>
    </>
  );
}
