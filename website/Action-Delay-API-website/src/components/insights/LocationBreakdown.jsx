import { useEffect, useState } from 'react';
import { formatValue } from '../../lib/compare/scale';
import { INSIGHT_SOURCES, medianOf, queryCompare, specWindow, successShare, useReliability, useSharedRange } from '../../lib/jobInsights';

const SLOWEST_SHOWN = 10;

/** Probe success share for a location: muted when healthy, amber below 99%, red below 95%. */
function SuccessCell({ counts }) {
  const share = successShare(counts);
  if (share == null) return <td class="py-1.5 pl-3 text-right text-gray">—</td>;
  const tone = share < 0.95 ? 'text-[var(--status-bad)] font-semibold' : share < 0.99 ? 'text-[var(--status-elevated)] font-semibold' : 'text-gray';
  const pct = share >= 0.9995 ? '100%' : `${(Math.floor(share * 1000) / 10).toFixed(1)}%`;
  return <td class={`py-1.5 pl-3 text-right tabular-nums whitespace-nowrap ${tone}`} title={`${counts.ok} of ${counts.total} probes succeeded`}>{pct}</td>;
}
const FASTEST_SHOWN = 3;

/** Every probe location's median and p90 for this job over the shared range, slowest first. */
export default function LocationBreakdown({ jobName, kind = 'job' }) {
  const source = INSIGHT_SOURCES[kind];
  const range = useSharedRange();
  const [rows, setRows] = useState(null);
  const [showAll, setShowAll] = useState(false);
  // Success per location, where the kind's probes report it (AI and perf).
  const reliability = useReliability(jobName, kind);
  const showSuccess = reliability != null;

  useEffect(() => {
    let alive = true;
    setRows(null);
    queryCompare({
      ...specWindow(range), maxPoints: 48,
      series: ['median', 'p90'].map((op) => ({
        family: source.locFamily, metric: source.locMetric, op, label: op,
        groupBy: 'locationName', filters: { jobName: [jobName] },
      })),
    })
      .then((series) => {
        if (!alive) return;
        // Each location's figure is the median of its bucket values over the window.
        const byLocation = new Map();
        for (const s of series) {
          if (!s.groupValue) continue;
          const entry = byLocation.get(s.groupValue) ?? { location: s.groupValue, median: null, p90: null };
          const value = medianOf((s.points ?? []).map((p) => p.y));
          if (s.key.startsWith('s0')) entry.median = value; else entry.p90 = value;
          byLocation.set(s.groupValue, entry);
        }
        setRows([...byLocation.values()].filter((r) => r.median != null).sort((a, b) => b.median - a.median));
      })
      .catch(() => { if (alive) setRows([]); });
    return () => { alive = false; };
  }, [jobName, kind, range]);

  if (rows && rows.length === 0) return null;

  const max = rows?.length ? Math.max(...rows.map((r) => r.median)) : 1;
  const collapsed = rows && !showAll && rows.length > SLOWEST_SHOWN + FASTEST_SHOWN;
  const visible = !rows ? [] : collapsed
    ? [...rows.slice(0, SLOWEST_SHOWN), null, ...rows.slice(-FASTEST_SHOWN)]
    : rows;

  return (
    <section class="surface p-4" aria-label="By probe location">
      <div class="flex items-baseline justify-between gap-2 flex-wrap mb-3">
        <h2 class="font-semibold text-lg">By probe location</h2>
        <span class="text-gray text-xs">{source.noun} over the selected range, slowest first</span>
      </div>
      {/* Roughly the loaded table: AI runs from a handful of locations, the others from dozens (13 shown). */}
      {!rows && <p role="status" class="chart-state" style={{ minHeight: kind === 'ai' ? '8rem' : '32rem' }}>Loading…</p>}
      {rows && (
        <div class="overflow-x-auto">
          <table class="w-full text-sm">
            <thead>
              <tr class="text-left text-xs uppercase tracking-wide text-gray">
                <th class="py-1.5 pr-3 font-semibold">Location</th>
                <th class="py-1.5 pr-3 font-semibold w-full">Median</th>
                <th class="py-1.5 font-semibold text-right">p90</th>
                {showSuccess && <th class="py-1.5 pl-3 font-semibold text-right">Success</th>}
              </tr>
            </thead>
            <tbody>
              {visible.map((r) => r === null ? (
                <tr key="gap"><td colSpan={showSuccess ? 4 : 3} class="py-1 text-center text-gray text-xs">⋯ {rows.length - SLOWEST_SHOWN - FASTEST_SHOWN} more ⋯</td></tr>
              ) : (
                <tr key={r.location} class="border-t border-gray-100 dark:border-gray-800">
                  <td class="py-1.5 pr-3"><a href={`/locations#${r.location}-row`} class="font-mono font-semibold">{r.location}</a></td>
                  <td class="py-1.5 pr-3">
                    <div class="flex items-center gap-2">
                      <div class="h-2 rounded-sm bg-[var(--accent-regular)] dark:bg-[var(--accent-dark)]" style={{ width: `${Math.max(2, (r.median / max) * 100)}%`, maxWidth: '70%' }} />
                      <span class="tabular-nums whitespace-nowrap">{formatValue(r.median, 'ms')}</span>
                    </div>
                  </td>
                  <td class="py-1.5 text-right tabular-nums whitespace-nowrap text-gray">{formatValue(r.p90, 'ms')}</td>
                  {showSuccess && <SuccessCell counts={reliability.locations[r.location]} />}
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length > SLOWEST_SHOWN + FASTEST_SHOWN && (
            <button type="button" class="mt-2 text-sm" onClick={() => setShowAll(!showAll)}>
              {showAll ? 'Show fewer' : `Show all ${rows.length} locations`}
            </button>
          )}
        </div>
      )}
    </section>
  );
}
