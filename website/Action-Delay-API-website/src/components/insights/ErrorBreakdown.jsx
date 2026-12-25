import { useEffect, useState } from 'react';
import SuccessRateGraph from '../graph/SuccessRateGraph';
import { specWindow, successShare, useReliability, useSharedRange } from '../../lib/jobInsights';
import { API_URL } from '../../lib/provider';

const MAX_LABEL = 90;

/**
 * Error text as the API stores it, made readable: "[AiError]: 3045: Unknown internal error"
 * becomes "AiError 3045: Unknown internal error", and a truncated JSON blob
 * ("[InferenceUpstreamError]: {"name":"AiError",...,"httpCode":502,") becomes
 * "InferenceUpstreamError (HTTP 502)".
 */
export function cleanError(raw) {
  const text = (raw ?? '').trim();
  const m = text.match(/^\[([^\]]+)\]:?\s*(.*)$/s);
  const kind = m ? m[1] : null;
  const rest = m ? m[2] : text;
  if (rest.startsWith('{')) {
    const code = rest.match(/"httpCode"\s*:\s*(\d+)/)?.[1];
    return `${kind ?? 'Error'}${code ? ` (HTTP ${code})` : ''}`;
  }
  return kind ? `${kind} ${rest}`.trim() : rest || 'Unknown error';
}

const pad2 = (n) => String(n).padStart(2, '0');
function lastSeen(ms) {
  const d = new Date(ms);
  const sameDay = d.toDateString() === new Date().toDateString();
  const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  return sameDay ? time : `${d.toLocaleDateString('default', { month: 'short', day: 'numeric' })} ${time}`;
}

/** Success over the shared range, a short success-rate strip, and each distinct error with its count. */
export default function ErrorBreakdown({ jobName, kind = 'ai', label }) {
  const range = useSharedRange();
  const reliability = useReliability(jobName, kind);
  const [errors, setErrors] = useState(undefined);

  useEffect(() => {
    let alive = true;
    setErrors(undefined);
    const { from, to } = specWindow(range);
    const enc = encodeURIComponent(jobName);
    fetch(`${API_URL}/v2/jobs/${enc}/erroranalytics?StartDateTime=${from}&EndDateTime=${to}&Metrics=AvgRunLength`)
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => {
        if (!alive) return;
        const byError = new Map();
        for (const p of body?.data?.points ?? []) {
          if (!p.count) continue;
          const key = cleanError(p.error);
          const e = byError.get(key) ?? { label: key, raw: p.error, count: 0, last: 0 };
          e.count += p.count;
          e.last = Math.max(e.last, Date.parse(p.timePeriod));
          byError.set(key, e);
        }
        setErrors([...byError.values()].sort((a, b) => b.count - a.count));
      })
      .catch(() => { if (alive) setErrors(null); });
    return () => { alive = false; };
  }, [jobName, range]);

  const share = successShare(reliability?.total);
  const errorTotal = errors?.reduce((n, e) => n + e.count, 0) ?? 0;

  return (
    <section class="surface p-4 stack gap-3" aria-label="Reliability">
      <div class="flex items-baseline justify-between gap-2 flex-wrap">
        <h2 class="font-semibold text-lg">Reliability</h2>
        <span class="text-sm">
          {share != null && (
            <span class={share < 0.95 ? 'text-[var(--status-bad)] font-semibold' : share < 0.99 ? 'text-[var(--status-elevated)] font-semibold' : ''}>
              Success {(Math.floor(share * 1000) / 10).toFixed(1)}%
            </span>
          )}
          {share != null && errors && ' · '}
          {errors && <span class="text-gray">{errorTotal ? `${errorTotal} error${errorTotal === 1 ? '' : 's'}` : 'no errors'} in range</span>}
        </span>
      </div>
      <SuccessRateGraph jobName={jobName} label={label} sharedRange compact />
      {errors === undefined && <p role="status" class="chart-state">Loading errors…</p>}
      {errors?.length === 0 && <p class="text-sm text-gray m-0">No errors in this range.</p>}
      {errors?.length > 0 && (
        <table class="w-full text-sm">
          <thead>
            <tr class="text-left text-xs uppercase tracking-wide text-gray">
              <th class="py-1.5 pr-3 font-semibold w-full">Error</th>
              <th class="py-1.5 pr-3 font-semibold text-right">Count</th>
              <th class="py-1.5 font-semibold text-right whitespace-nowrap">Last seen</th>
            </tr>
          </thead>
          <tbody>
            {errors.map((e) => (
              <tr key={e.label} class="border-t border-gray-100 dark:border-gray-800">
                <td class="py-1.5 pr-3 break-words" title={e.raw}>{e.label.length > MAX_LABEL ? `${e.label.slice(0, MAX_LABEL - 1)}…` : e.label}</td>
                <td class="py-1.5 pr-3 text-right tabular-nums">{e.count}</td>
                <td class="py-1.5 text-right tabular-nums whitespace-nowrap text-gray">{lastSeen(e.last)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
