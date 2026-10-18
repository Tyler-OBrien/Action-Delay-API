import { useEffect, useState } from 'preact/hooks';
import { ROUTING_PLANS, pct } from '../../lib/servedFrom';

const CONTINENTS = [
  ['NA', 'North America'], ['EU', 'Europe'], ['AS', 'Asia'], ['SA', 'South America'],
  ['OC', 'Oceania'], ['AF', 'Africa'], ['ME', 'Middle East'],
];
/** Below this peak a row never really leaves; a swing under this fraction of its peak is steady all day. */
const NEVER = 0.01;
const STEADY_SWING = 0.25;
const COLUMNS = '7.5rem minmax(0, 1fr) 6.5rem';
/** Three 24px rows, their gaps and the hour axis. */
const ROWS_MIN_HEIGHT = '6.75rem';

const pad2 = (n) => String(n).padStart(2, '0');

/** UTC-hour array -> the viewer's local hours (index 0 = local midnight). */
function toLocal(hours) {
  const offset = Math.round(-new Date().getTimezoneOffset() / 60);
  return Array.from({ length: 24 }, (_, h) => hours?.[(((h - offset) % 24) + 24) % 24] ?? null);
}

/** The local hour with the highest share, or null when the row has no time-of-day pattern. */
function peakOf(local) {
  const known = local.map((v, h) => [h, v]).filter(([, v]) => v != null);
  if (known.length < 12) return null;
  const values = known.map(([, v]) => v);
  const max = Math.max(...values), min = Math.min(...values);
  if (max < NEVER || max - min < STEADY_SWING * max) return null;
  return known.reduce((a, b) => (b[1] > a[1] ? b : a));
}

function Row({ label, local, peak, onClick }) {
  const LabelTag = onClick ? 'button' : 'span';
  return (
    <div class="grid items-center gap-x-3" style={{ gridTemplateColumns: COLUMNS }}>
      <LabelTag type={onClick ? 'button' : undefined} onClick={onClick}
        class={`text-sm font-medium truncate text-left ${onClick ? 'hover:underline cursor-pointer' : ''}`}>
        {label}
      </LabelTag>
      <div class="grid gap-0.5" style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}>
        {local.map((v, h) => (
          <div key={h} title={`${pad2(h)}:00 · ${v == null ? 'no data' : `${pct(v)} another continent`}`}
            class="h-6 rounded-sm bg-[var(--surface-bg-hover)] overflow-hidden">
            {/* √ scale over a fixed 0–100%: an 11% peak stays visible beside a 100% one. */}
            {v != null && v > 0 && <div class="h-full" style={{ background: 'var(--status-bad)', opacity: Math.sqrt(v).toFixed(2) }} />}
          </div>
        ))}
      </div>
      <span class="text-xs text-gray tabular-nums text-right whitespace-nowrap">
        peak <strong class="text-[var(--status-bad)]">{pct(peak[1])}</strong> · {pad2(peak[0])}:00
      </span>
    </div>
  );
}

function Chip({ pressed, onClick, children }) {
  return (
    <button type="button" aria-pressed={pressed} onClick={onClick}
      class={`px-2.5 py-0.5 rounded-full border text-xs font-semibold ${pressed
        ? 'bg-[var(--accent-regular)] border-[var(--accent-regular)] text-white'
        : 'border-[var(--surface-border)] bg-[var(--surface-bg)] hover:bg-[var(--surface-bg-hover)]'}`}>
      {children}
    </button>
  );
}

/**
 * When traffic leaves its continent, by hour of day: per continent for the selected
 * plan, or per plan for one continent. Rows that never leave or are steady all day
 * are left out; they say nothing about time of day.
 */
export default function RerouteHours({ planKey, onSelect }) {
  // undefined while loading, null if the request failed.
  const [data, setData] = useState(undefined);
  const [view, setView] = useState('continent');
  const [continent, setContinent] = useState('all');

  useEffect(() => {
    let alive = true;
    fetch('/api/routing-hours')
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => { if (alive) setData(body?.plans ? body : null); })
      .catch(() => { if (alive) setData(null); });
    return () => { alive = false; };
  }, []);

  const loading = data === undefined;
  if (!planKey || data === null || (!loading && !data.plans[planKey])) return null;
  const plan = loading ? ROUTING_PLANS.find((p) => p.key === planKey) : data.plans[planKey];
  if (!plan) return null;

  const rows = loading ? [] : view === 'continent'
    ? CONTINENTS.map(([code, name]) => ({ key: code, label: name, local: toLocal(plan.byContinent?.[code]) }))
    : ROUTING_PLANS.filter((p) => data.plans[p.key]).map((p) => {
      const d = data.plans[p.key];
      return { key: p.key, label: p.label, local: toLocal(continent === 'all' ? d.all : d.byContinent?.[continent]), onClick: () => onSelect?.(p.key) };
    });
  const shown = rows.map((r) => ({ ...r, peak: peakOf(r.local) })).filter((r) => r.peak);

  const continentName = CONTINENTS.find(([c]) => c === continent)?.[1];
  const title = view === 'continent'
    ? `When ${plan.label} leaves the continent`
    : `When each plan leaves ${continentName ?? 'the continent'}`;
  const empty = view === 'continent'
    ? `No time-of-day pattern for ${plan.label} in the last 3 days.`
    : `No time-of-day pattern${continentName ? ` in ${continentName}` : ''} in the last 3 days.`;

  return (
    <section class="surface p-4 mb-8" aria-label="Rerouting by hour of day">
      <div class="flex items-center justify-between gap-2 flex-wrap mb-3">
        <h3 class="text-lg font-semibold m-0">{title}</h3>
        <div class="flex items-center gap-2 flex-wrap">
          <span class="text-xs text-gray">Last 3 days · your time</span>
          <Chip pressed={view === 'continent'} onClick={() => setView('continent')}>By continent</Chip>
          <Chip pressed={view === 'plan'} onClick={() => setView('plan')}>By plan</Chip>
        </div>
      </div>
      {view === 'plan' && (
        <div class="flex gap-1.5 flex-wrap mb-3" role="group" aria-label="Continent">
          <Chip pressed={continent === 'all'} onClick={() => setContinent('all')}>All</Chip>
          {CONTINENTS.map(([code, name]) => (
            <Chip key={code} pressed={continent === code} onClick={() => setContinent(code)}><span title={name}>{code}</span></Chip>
          ))}
        </div>
      )}
      {/* Room for three rows, so the usual answer lands without moving the page. */}
      <div style={{ minHeight: ROWS_MIN_HEIGHT }} aria-busy={loading}>
      {loading ? (
        <div class="stack gap-1.5">
          {[0, 1, 2].map((i) => (
            <div key={i} class="grid items-center gap-x-3" style={{ gridTemplateColumns: COLUMNS }}>
              <span class="h-4 w-20 rounded bg-[var(--surface-bg-hover)] animate-pulse" />
              <span class="h-6 rounded-sm bg-[var(--surface-bg-hover)] animate-pulse" />
              <span />
            </div>
          ))}
        </div>
      ) : !shown.length ? <p class="text-sm text-gray m-0">{empty}</p> : (
        <div class="overflow-x-auto">
          <div class="stack gap-1.5 min-w-[34rem]">
            {shown.map((r) => <Row key={r.key} label={r.label} local={r.local} peak={r.peak} onClick={r.onClick} />)}
            <div class="grid gap-x-3" style={{ gridTemplateColumns: COLUMNS }} aria-hidden="true">
              <span />
              <div class="grid text-[10px] text-gray tabular-nums" style={{ gridTemplateColumns: 'repeat(24, minmax(0, 1fr))' }}>
                {Array.from({ length: 24 }, (_, h) => <span key={h}>{h % 6 === 0 || h === 23 ? pad2(h) : ''}</span>)}
              </div>
            </div>
          </div>
        </div>
      )}
      </div>
    </section>
  );
}
