import { useEffect, useState } from 'preact/hooks';
import { ROUTING_PLANS, pct } from '../../lib/servedFrom';
import { abroadByHour, regionPoints } from '../../lib/regionRouting';
import { useNearScreen } from './useNearScreen';

const CONTINENTS = [
  ['NA', 'North America'], ['EU', 'Europe'], ['AS', 'Asia'], ['SA', 'South America'],
  ['OC', 'Oceania'], ['AF', 'Africa'], ['ME', 'Middle East'],
];
const HOUR = 60 * 60 * 1000;
/** The last 3 days, one point per hour. */
const HOURS = 72;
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

function Row({ label, local, peak }) {
  return (
    <div class="grid items-center gap-x-3" style={{ gridTemplateColumns: COLUMNS }}>
      <span class="text-sm font-medium truncate text-left">
        {label}
      </span>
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

/**
 * When the selected plan's traffic leaves its continent, by hour of day, per continent.
 * Rows that never leave or are steady all day are left out; they say nothing about time
 * of day. (The plan comparison above already covers plans side by side.)
 * Loads once the page is `ready` and this is nearly on screen, so it doesn't slow the answer above.
 */
export default function RerouteHours({ planKey, ready }) {
  const [ref, near] = useNearScreen(ready);
  // Per continent, the share by UTC hour: undefined while loading, null if the request failed.
  const [data, setData] = useState(undefined);
  const plan = ROUTING_PLANS.find((p) => p.key === planKey);

  useEffect(() => {
    if (!near) return;
    let alive = true;
    setData(undefined);
    const to = Math.ceil(Date.now() / HOUR) * HOUR;
    const window = { from: to - HOURS * HOUR, to };
    Promise.all(CONTINENTS.map(async ([code]) => [code, abroadByHour(await regionPoints(plan.job, code, window, HOURS), code)]))
      .then((continents) => { if (alive) setData(Object.fromEntries(continents)); })
      .catch(() => { if (alive) setData(null); });
    return () => { alive = false; };
  }, [near, plan]);

  if (data === null) return null;
  const loading = data === undefined;
  const rows = loading ? [] : CONTINENTS.map(([code, name]) => ({ key: code, label: name, local: toLocal(data[code]) }));
  const shown = rows.map((r) => ({ ...r, peak: peakOf(r.local) })).filter((r) => r.peak);

  return (
    <section ref={ref} class="surface p-4 mb-8" aria-label="Rerouting by hour of day">
      <div class="flex items-center justify-between gap-2 flex-wrap mb-3">
        <h3 class="text-lg font-semibold m-0">When {plan.label} leaves the continent</h3>
        <span class="text-xs text-gray">Last 3 days · your time</span>
      </div>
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
      ) : !shown.length ? <p class="text-sm text-gray m-0">No time-of-day pattern for {plan.label} in the last 3 days.</p> : (
        <div class="overflow-x-auto">
          <div class="stack gap-1.5 min-w-[34rem]">
            {shown.map((r) => <Row key={r.key} label={r.label} local={r.local} peak={r.peak} />)}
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
