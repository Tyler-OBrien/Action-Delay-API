import { useState } from 'react';
import { createPortal } from 'preact/compat';

// Drops per connection for every day, one row per source: a weekly rhythm or one bad day shows at a glance,
// where nine lines over each other would hide it.
const STEPS = [[0.5, 'under 0.5'], [2, '0.5–2'], [5, '2–5'], [10, '5–10'], [Infinity, '10 or more']];
const step = (drops) => STEPS.findIndex(([below]) => drops < below);
const day = (x, options) => new Date(x).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', ...options });
const isWeekend = (x) => [0, 6].includes(new Date(x).getUTCDay());
const mean = (days) => days.reduce((sum, d) => sum + d.drops, 0) / days.length;

/** What the colours say, for screen readers. */
export function describeDays(label, days) {
  const most = days.reduce((a, b) => (b.drops > a.drops ? b : a));
  const weekend = days.filter((d) => isWeekend(d.x)), week = days.filter((d) => !isWeekend(d.x));
  const parts = [week.length && `${mean(week).toFixed(1)} on weekdays`, weekend.length && `${mean(weekend).toFixed(1)} at weekends`].filter(Boolean);
  return `${label}: ${parts.join(', ')}, most on ${day(most.x)} (${most.drops.toFixed(1)})`;
}

export default function DropDays({ rows, renderSource }) {
  const [tip, setTip] = useState(null);
  const shown = rows.filter((r) => r.days?.length);
  const columns = [...new Set(shown.flatMap((r) => r.days.map((d) => d.x)))].sort((a, b) => a - b);
  if (columns.length < 3) return null;
  const grid = { gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))`, columnGap: columns.length > 100 ? 0 : columns.length > 45 ? 1 : 2 };
  const mondays = columns.map((x, i) => [x, i]).filter(([x]) => new Date(x).getUTCDay() === 1);
  const every = Math.ceil(mondays.length / 7);
  const show = (row, x, drops) => (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    setTip({ text: `${row.label} · ${day(x, { weekday: 'short' })}: ${drops === undefined ? 'no data' : drops.toFixed(1)}`, left: Math.max(8, Math.min(box.left, window.innerWidth - 260)), top: Math.max(8, box.top - 40) });
  };
  return <section aria-label="Drops each day" className="mt-6">
    <h3 className="text-sm font-medium">Drops each day</h3>
    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Per connection, by UTC day. The marks under the days are weekends.</p>
    <p className="drop-days-key text-xs text-gray-500 dark:text-gray-400">{STEPS.map(([, label], i) => <span key={label}><i data-step={i} aria-hidden="true" />{label}</span>)}</p>
    <div className="drop-days" onPointerLeave={() => setTip(null)}>
      {shown.map((row) => {
        const drops = new Map(row.days.map((d) => [d.x, d.drops]));
        return <div key={row.sourceId} className="drop-days-row text-sm">
          <div>{renderSource(row)}</div>
          <div role="img" aria-label={describeDays(row.label, row.days)} className="drop-days-cells" style={grid}>
            {columns.map((x) => <i key={x} data-step={drops.has(x) ? step(drops.get(x)) : undefined} onPointerEnter={show(row, x, drops.get(x))} />)}
          </div>
        </div>;
      })}
      <div className="drop-days-row drop-days-axis text-xs text-gray-500 dark:text-gray-400" aria-hidden="true">
        <div />
        <div className="drop-days-cells" style={grid}>
          {columns.map((x, i) => <b key={x} style={{ gridColumn: i + 1 }} data-weekend={isWeekend(x) || undefined} />)}
          {mondays.filter((_, i) => i % every === 0).filter(([, i]) => i < columns.length - 1).map(([x, i]) => <span key={x} style={{ gridColumn: i + 1 }}>{day(x)}</span>)}
        </div>
      </div>
    </div>
    {tip && createPortal(<span role="tooltip" className="compare-tooltip" style={{ left: tip.left, top: tip.top }}>{tip.text}</span>, document.body)}
  </section>;
}
