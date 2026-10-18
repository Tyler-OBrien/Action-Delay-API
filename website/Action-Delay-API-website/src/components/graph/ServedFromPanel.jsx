import { useEffect, useRef, useState } from 'preact/hooks';
import { cityColours, pct, summarise } from '../../lib/servedFrom';

/**
 * /locations shows these two, calling Spectrum (Enterprise's best routing tier) "Enterprise";
 * /routing-beta passes the selected plan plus Spectrum.
 */
const DEFAULT_PLANS = ['spectrum', 'free'];
const DEFAULT_LABELS = { spectrum: 'Enterprise' };
const DAY = 24 * 60 * 60 * 1000;
const PLAN_BLOCK_REM = 16;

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

function HourStrip({ hourly, colour, byDate }) {
  if (!hourly?.length) return null;
  return (
    <div>
      <div class="grid gap-0.5" style={{ gridTemplateColumns: `repeat(${hourly.length}, minmax(0, 1fr))` }}>
        {hourly.map((h) => {
          const d = new Date(h.time);
          return (
            <div key={h.time} class="flex flex-col-reverse h-8 rounded-sm overflow-hidden bg-[var(--surface-bg-hover)]"
              title={`${byDate ? `${d.toLocaleDateString('default', { month: 'short', day: 'numeric' })} ` : ''}${pad2(d.getHours())}:00 · ${h.shares.map((s) => `${cityText(s)} ${pct(s.share)}`).join(', ')}`}>
              {h.shares.map((s) => <div key={s.iata} style={{ height: `${s.share * 100}%`, background: colour(s.iata) }} />)}
            </div>
          );
        })}
      </div>
      <div class="grid text-[10px] text-gray tabular-nums mt-0.5" style={{ gridTemplateColumns: `repeat(${hourly.length}, minmax(0, 1fr))` }} aria-hidden="true">
        {hourly.map((h, i) => {
          const d = new Date(h.time);
          if (byDate) return <span key={h.time}>{i % 4 === 0 ? d.toLocaleDateString('default', { month: 'short', day: 'numeric' }) : ''}</span>;
          const hr = d.getHours();
          return <span key={h.time}>{i === 0 || hr % 6 === 0 ? pad2(hr) : ''}</span>;
        })}
      </div>
    </div>
  );
}

function PlanBlock({ label, data, colour, home, byDate }) {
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
      <HourStrip hourly={data.hourly} colour={colour} byDate={byDate} />
    </div>
  );
}

/** "Where requests were served" for one location, loaded when its row is expanded. */
export default function ServedFromPanel({ detailsId, location, plans = DEFAULT_PLANS, range = null, labels = DEFAULT_LABELS }) {
  const [data, setData] = useState(null);
  const [state, setState] = useState('idle');
  const loadedKey = useRef(null);
  const planList = plans.join(',');
  const query = `location=${encodeURIComponent(location)}`
    + (plans === DEFAULT_PLANS ? '' : `&plans=${encodeURIComponent(planList)}`)
    + (range ? `&from=${Math.round(range.from)}&to=${Math.round(range.to)}` : '');

  useEffect(() => {
    const details = detailsId ? document.getElementById(detailsId) : null;
    const load = () => {
      if ((details && !details.open) || loadedKey.current === query) return;
      loadedKey.current = query;
      setState('loading');
      fetch(`/api/served-from?${query}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((body) => { if (loadedKey.current === query) { setData(body); setState('done'); } })
        .catch(() => setState('done'));
    };
    load();
    details?.addEventListener('toggle', load);
    return () => details?.removeEventListener('toggle', load);
  }, [detailsId, query]);

  // Roughly the loaded height per plan, so an expanding row opens in one step rather than two.
  if (state === 'loading') return <p class="chart-state" style={{ minHeight: `${plans.length * PLAN_BLOCK_REM}rem` }}>Loading where requests were served…</p>;
  if (!data?.plans || !plans.some((k) => data.plans[k]?.shares?.length)) return null;

  const keys = plans.filter((k) => data.plans[k]);
  const colour = cityColours(...keys.map((k) => data.plans[k]?.shares));
  const span = (data.to ?? 0) - (data.from ?? 0);
  const byDate = span > 2 * DAY;
  const spanText = !span || span <= 1.5 * DAY ? 'Last 24 h' : `Last ${Math.round(span / DAY)} days`;
  return (
    <section class="stack gap-4 mb-4" aria-label="Where requests were served">
      <div class="flex items-baseline justify-between gap-2 flex-wrap">
        <h3 class="text-base font-semibold m-0">Where requests were served</h3>
        <span class="text-xs text-gray">{spanText} · {byDate ? 'each bar is a slice of the range' : 'each hour shown in your time'}</span>
      </div>
      {keys.map((k) => <PlanBlock key={k} label={labels?.[k] ?? data.plans[k].label ?? k} data={data.plans[k]} colour={colour} home={data.location} byDate={byDate} />)}
    </section>
  );
}
