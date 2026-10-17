import { useEffect, useRef, useState } from 'preact/hooks';
import { pct, summarise } from '../../lib/servedFrom';

const PLANS = [
  { key: 'enterprise', label: 'Enterprise' },
  { key: 'free', label: 'Free' },
];

// Top city first. The same city keeps its colour across both plans in a row, so
// the Enterprise and Free bars compare directly.
const PALETTE = ['var(--accent-regular)', '#f59e0b', '#14b8a6', '#ec4899', '#0ea5e9', '#84cc16'];
// Past the palette, cities get greys rather than reusing a colour from an earlier city.
const OVERFLOW = ['#64748b', '#94a3b8', '#475569', '#cbd5e1'];
const UNKNOWN = 'rgba(148,163,184,0.35)';

function colourMap(plans) {
  const order = [];
  for (const { key } of PLANS) for (const s of plans[key]?.shares ?? []) {
    if (s.iata !== '?' && !order.includes(s.iata)) order.push(s.iata);
  }
  return (iata) => {
    if (iata === '?') return UNKNOWN;
    const i = order.indexOf(iata);
    return i < PALETTE.length ? PALETTE[i] : OVERFLOW[(i - PALETTE.length) % OVERFLOW.length];
  };
}

const cityText = (s) => (s.iata === '?' ? 'Unknown PoP' : s.iata);
const fmtMs = (ms) => (ms == null ? '—' : ms >= 1000 ? `${(ms / 1000).toFixed(2)} s` : `${Math.round(ms)} ms`);
const fmtKm = (km) => (km == null ? '—' : `${km.toLocaleString()} km`);
const pad2 = (n) => String(n).padStart(2, '0');

function ShareBar({ shares, colour }) {
  return (
    <div class="flex h-6 w-full overflow-hidden rounded-md" role="img" aria-label={shares.map((s) => `${cityText(s)} ${pct(s.share)}`).join(', ')}>
      {shares.map((s) => (
        <div key={s.iata} title={`${cityText(s)} ${pct(s.share)}`}
          class="h-full flex items-center justify-center text-[11px] font-semibold text-white overflow-hidden whitespace-nowrap"
          style={{ width: `${s.share * 100}%`, background: colour(s.iata) }}>
          {s.share >= 0.12 ? `${cityText(s)} ${pct(s.share)}` : ''}
        </div>
      ))}
    </div>
  );
}

function HourStrip({ hourly, colour }) {
  if (!hourly?.length) return null;
  return (
    <div>
      <div class="grid gap-0.5" style={{ gridTemplateColumns: `repeat(${hourly.length}, minmax(0, 1fr))` }}>
        {hourly.map((h) => {
          const d = new Date(h.time);
          return (
            <div key={h.time} class="flex flex-col-reverse h-8 rounded-sm overflow-hidden bg-[var(--surface-bg-hover)]"
              title={`${pad2(d.getHours())}:00 · ${h.shares.map((s) => `${cityText(s)} ${pct(s.share)}`).join(', ')}`}>
              {h.shares.map((s) => <div key={s.iata} style={{ height: `${s.share * 100}%`, background: colour(s.iata) }} />)}
            </div>
          );
        })}
      </div>
      <div class="grid text-[10px] text-gray tabular-nums mt-0.5" style={{ gridTemplateColumns: `repeat(${hourly.length}, minmax(0, 1fr))` }} aria-hidden="true">
        {hourly.map((h, i) => {
          const hr = new Date(h.time).getHours();
          return <span key={h.time}>{i === 0 || hr % 6 === 0 ? pad2(hr) : ''}</span>;
        })}
      </div>
    </div>
  );
}

function PlanBlock({ label, data, colour, home }) {
  if (!data?.shares?.length) return null;
  const sentence = summarise(label, data.shares, undefined, home);
  return (
    <div class="stack gap-2">
      <div class="flex items-baseline justify-between gap-2 flex-wrap">
        <h4 class="font-semibold text-sm m-0">{label}</h4>
        {sentence && <span class="text-xs text-gray">{sentence}</span>}
      </div>
      <ShareBar shares={data.shares} colour={colour} />
      <table class="text-xs w-full max-w-xl">
        <thead>
          <tr class="text-left text-gray">
            <th class="font-medium py-0.5 pr-3">Served from</th>
            <th class="font-medium py-0.5 pr-3 text-right">Share</th>
            <th class="font-medium py-0.5 pr-3 text-right">Median</th>
            <th class="font-medium py-0.5 text-right">Distance</th>
          </tr>
        </thead>
        <tbody>
          {data.shares.filter((s) => s.share >= 0.005).map((s) => (
            <tr key={s.iata} class="border-t border-gray-100 dark:border-gray-800">
              <td class="py-0.5 pr-3">
                <span class="inline-block w-2.5 h-2.5 rounded-sm mr-1.5 align-middle" style={{ background: colour(s.iata) }} />
                <span class="font-mono font-semibold">{cityText(s)}</span>
                {s.name && <span class="text-gray"> · {s.name.split(',')[0]}</span>}
              </td>
              <td class="py-0.5 pr-3 text-right tabular-nums">{pct(s.share)}</td>
              <td class="py-0.5 pr-3 text-right tabular-nums">{fmtMs(s.medianMs)}</td>
              <td class="py-0.5 text-right tabular-nums text-gray">{fmtKm(s.km)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <HourStrip hourly={data.hourly} colour={colour} />
    </div>
  );
}

/** "Where requests were served" for one location, loaded when its row is expanded. */
export default function ServedFromPanel({ detailsId, location }) {
  const [data, setData] = useState(null);
  const [state, setState] = useState('idle');
  const started = useRef(false);

  useEffect(() => {
    const details = document.getElementById(detailsId);
    if (!details) return;
    const load = () => {
      if (!details.open || started.current) return;
      started.current = true;
      setState('loading');
      fetch(`/api/served-from?location=${encodeURIComponent(location)}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((body) => { setData(body); setState('done'); })
        .catch(() => setState('done'));
    };
    load();
    details.addEventListener('toggle', load);
    return () => details.removeEventListener('toggle', load);
  }, [detailsId, location]);

  if (state === 'loading') return <p class="chart-state">Loading where requests were served…</p>;
  if (!data?.plans || !PLANS.some((p) => data.plans[p.key]?.shares?.length)) return null;

  const colour = colourMap(data.plans);
  return (
    <section class="stack gap-4 mb-4" aria-label="Where requests were served">
      <div class="flex items-baseline justify-between gap-2 flex-wrap">
        <h3 class="text-base font-semibold m-0">Where requests were served</h3>
        <span class="text-xs text-gray">Last 24 h · each hour shown in your time</span>
      </div>
      {PLANS.map((p) => <PlanBlock key={p.key} label={p.label} data={data.plans[p.key]} colour={colour} home={data.location} />)}
    </section>
  );
}
