import CompareTooltip from './CompareTooltip';
import DropDays from './DropDays';
import { formatLifetimeDuration } from '../../lib/compare/lifetime';
import { rawValue } from '../../lib/compare/scale';
import { compareColor } from './chartTheme';

const lifetimes = [['medianDuration', 'Median lifetime'], ['p90Duration', 'p90'], ['maxDuration', 'Longest']];
function Duration({ value }) {
  return <CompareTooltip label={`${formatLifetimeDuration(value)}; base value ${rawValue(value, 'ms')}`}>{formatLifetimeDuration(value)}</CompareTooltip>;
}
function Drops({ value }) {
  return typeof value === 'number' ? <CompareTooltip label={`${value.toFixed(2)} per connection per day`}>{value === 0 ? '0' : value.toFixed(1)}</CompareTooltip> : <CompareTooltip label="Not enough data yet">—</CompareTooltip>;
}
const hasSpread = r => [r.p10Duration, r.medianDuration, r.p90Duration, r.maxDuration].every(v => typeof v === 'number' && Number.isFinite(v));
const SPREAD_TICKS = [[60000, '1 min'], [3600000, '1 h'], [86400000, '1 day']];
/** Lifetimes run from seconds to days, so the axis is logarithmic. Gives a lifetime's place on it in percent. */
function spreadScale(rows) {
  const shown = rows.filter(hasSpread);
  if (!shown.length) return null;
  const low = Math.log(Math.max(1000, Math.min(60000, ...shown.map(r => r.p10Duration)) / 1.5));
  const high = Math.log(Math.max(86400000, ...shown.map(r => r.maxDuration)));
  return ms => Math.max(0, Math.min(100, (Math.log(Math.max(ms, 1)) - low) / (high - low) * 100));
}
function Spread({ row, color, at }) {
  if (!at || !hasSpread(row)) return <span>—</span>;
  const from = at(row.p10Duration), to = at(row.p90Duration);
  const text = `One in ten ended within ${formatLifetimeDuration(row.p10Duration)}, half within ${formatLifetimeDuration(row.medianDuration)}, one in ten lasted over ${formatLifetimeDuration(row.p90Duration)}`;
  return <CompareTooltip label={text}><span role="img" aria-label={text} className="lifetime-spread">
    {SPREAD_TICKS.map(([ms]) => <span key={ms} className="tick" style={{ left: `${at(ms)}%` }} />)}
    <span className="reach" style={{ left: `${to}%`, width: `${at(row.maxDuration) - to}%`, backgroundColor: color }} />
    <span className="middle" style={{ left: `${from}%`, width: `${to - from}%`, backgroundColor: color }} />
    <span className="median" style={{ left: `${at(row.medianDuration)}%`, backgroundColor: color }} />
  </span></CompareTooltip>;
}
function Source({ row, color }) {
  return <span><span aria-hidden="true" className="inline-block w-3 h-3 rounded-xs mr-2" style={{ backgroundColor: color }} /><CompareTooltip label={row.sourceId}>{row.label}</CompareTooltip></span>;
}
function Reports({ count }) {
  return <span>{count.toLocaleString()}{count > 0 && count < 5 && <small className="block text-gray-500 dark:text-gray-400">Limited reports</small>}</span>;
}
export default function LifetimeResults({ result }) {
  if (result.lifetimeSummaryUnavailable) return <p role="status">Lifetime summary unavailable. See Lifetimes over time for available reports.</p>;
  // Fewest drops first; sources without that number keep their order at the end.
  const rows = [...(result.lifetimeSummary ?? [])].sort((a, b) => (a.dropsPerDay ?? Infinity) - (b.dropsPerDay ?? Infinity) || 0);
  if (!rows.length) return <p>No reports in this window.</p>;
  const color = (row, index) => {
    const chartIndex = result.series.findIndex(s => s.sourceId === row.sourceId);
    return compareColor(row.label, chartIndex < 0 ? index : chartIndex);
  };
  const at = spreadScale(rows);
  return <section className="my-4" aria-label="Reported connection lifetimes">
    <h3 className="text-sm font-medium">Drops per day</h3>
    <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 mb-3">How often one connection drops in a day, on average. Lifetimes only count connections that have ended; one in ten of those lasted longer than p90.
      {typeof result.directDrops === 'number' && ` The same connections straight to the server, without a CDN, dropped ${result.directDrops === 1 ? 'once' : `${result.directDrops.toLocaleString()} times`} in all.`}</p>
    <div className="hidden md:block">
      <table className="w-full text-sm text-left">
        <thead><tr className="border-b border-gray-200 dark:border-gray-700">
          {['Source', 'Drops per day', ...lifetimes.map(t => t[1])].map(t => <th key={t} scope="col" className="py-2 pr-4 font-medium">{t}</th>)}
          <th scope="col" className="hidden lg:table-cell py-2 pr-4 font-medium">Spread{at && <span aria-hidden="true" className="lifetime-spread">{SPREAD_TICKS.map(([ms, label]) => <span key={ms} className="label" style={{ left: `${at(ms)}%` }}>{label}</span>)}</span>}</th>
          <th scope="col" className="py-2 pr-4 font-medium">Drops in all</th>
        </tr></thead>
        <tbody>{rows.map((row, index) => <tr key={row.sourceId} className="border-b border-gray-100 dark:border-gray-800">
          <th scope="row" className="py-2.5 pr-4 font-medium"><Source row={row} color={color(row,index)} /></th>
          <td className="pr-4 font-medium"><Drops value={row.dropsPerDay} /></td>
          {lifetimes.map(([key]) => <td key={key} className="pr-4"><Duration value={row[key]} /></td>)}
          <td className="hidden lg:table-cell pr-4 align-middle"><Spread row={row} color={color(row,index)} at={at} /></td>
          <td><Reports count={row.count} /></td>
        </tr>)}</tbody>
      </table>
    </div>
    <div className="md:hidden grid gap-2 items-stretch">{rows.map((row,index) => <article key={row.sourceId} className="border border-gray-200 dark:border-gray-700 rounded-lg p-2.5">
      <h4 className="font-medium text-sm"><Source row={row} color={color(row,index)} /></h4>
      <dl className="mt-2 grid grid-cols-3 gap-2 text-sm">
        <div><dt className="text-xs text-gray-500 dark:text-gray-400">Drops per day</dt><dd className="font-medium"><Drops value={row.dropsPerDay} /></dd></div>
        {lifetimes.map(([key,label]) => <div key={key}><dt className="text-xs text-gray-500 dark:text-gray-400">{label}</dt><dd><Duration value={row[key]} /></dd></div>)}
        <div><dt className="text-xs text-gray-500 dark:text-gray-400">Drops in all</dt><dd><Reports count={row.count} /></dd></div>
      </dl>
    </article>)}</div>
    {at && <p className="hidden lg:block text-xs text-gray-500 dark:text-gray-400 mt-3">Spread: the bar is the middle 80% of lifetimes, the mark the median, and the line ends at the longest. Log scale.</p>}
    <DropDays rows={rows} renderSource={row => <Source row={row} color={color(row,rows.indexOf(row))} />} />
    <details className="mt-4 text-sm"><summary className="cursor-pointer">Source details</summary>
      {rows.map(row => <p key={row.sourceId} className="mt-3 break-words"><strong>{row.label}</strong> · {row.sourceId}<br />
        {row.lastReportedAt ? <>Latest report: <time dateTime={row.lastReportedAt}>{new Date(row.lastReportedAt).toLocaleString()}</time></> : 'No reports in this window.'}
      </p>)}
    </details>
  </section>;
}
