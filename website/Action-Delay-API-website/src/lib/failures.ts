// A job's failed runs or requests over the range chosen on the page, for the chart and the list on job pages.

import { useEffect, useState } from 'preact/hooks';
import { jobWindow, useSharedRange, type InsightKind } from './jobInsights';
import { API_URL } from './provider';

export interface Failure { text: string; /** As the API has it. */ raw: string; count: number; last: number }
export interface Failures { times: { x: number; count: number; texts: string[] }[]; kinds: Failure[]; total: number }

/**
 * Error text as the API stores it, made readable: "[Timeout] Timeout of 30000 :(" becomes "No answer within 30 s",
 * "[AiError]: 3045: Unknown internal error" becomes "AiError 3045: Unknown internal error", and a cut-off JSON blob
 * ("[InferenceUpstreamError]: {"name":"AiError",...,"httpCode":502,") becomes "InferenceUpstreamError (HTTP 502)".
 */
export function failureText(raw: string | null | undefined): string {
  const text = (raw ?? '').trim();
  const timeout = text.match(/^\[Timeout\]:?\s*Timeout of (\d+)/i);
  if (timeout) return `No answer within ${Number(timeout[1]) / 1000} s`;
  const m = text.match(/^\[([^\]]+)\]:?\s*(.*)$/s);
  const kind = m ? m[1] : null, rest = m ? m[2] : text;
  if (rest.startsWith('{')) {
    const code = rest.match(/"httpCode"\s*:\s*(\d+)/)?.[1];
    return `${kind ?? 'Error'}${code ? ` (HTTP ${code})` : ''}`;
  }
  return kind ? `${kind} ${rest}`.trim() : rest || 'Unknown error';
}

export function countFailures(points: { timePeriod: string; error: string; count: number }[]): Failures {
  const kinds = new Map<string, Failure>(), times = new Map<number, { x: number; count: number; texts: string[] }>();
  let total = 0;
  for (const p of points) {
    if (!p.count) continue;
    const text = failureText(p.error), at = Date.parse(p.timePeriod);
    const kind = kinds.get(text) ?? { text, raw: p.error, count: 0, last: 0 };
    kind.count += p.count;
    kind.last = Math.max(kind.last, at);
    kinds.set(text, kind);
    const time = times.get(at) ?? { x: at, count: 0, texts: [] };
    time.count += p.count;
    time.texts.push(`${text}: ${p.count}`);
    times.set(at, time);
    total += p.count;
  }
  return { times: [...times.values()].sort((a, b) => a.x - b.x), kinds: [...kinds.values()].sort((a, b) => b.count - a.count), total };
}

const requests = new Map<string, Promise<Failures>>();

/** Undefined while loading, null when it couldn't be read. */
export function useFailures(jobName: string, kind: InsightKind): Failures | null | undefined {
  const range = useSharedRange();
  const [failures, setFailures] = useState<Failures | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    setFailures(undefined);
    const key = `${jobName} ${JSON.stringify(range)}`;
    let request = requests.get(key);
    if (!request) {
      request = jobWindow(range, kind, jobName)
        .then(({ from, to }) => fetch(`${API_URL}/v2/jobs/${encodeURIComponent(jobName)}/erroranalytics?StartDateTime=${from}&EndDateTime=${to}&Metrics=AvgRunLength`))
        .then(async (r) => (r.ok ? countFailures((await r.json()).data?.points ?? []) : Promise.reject(new Error(`HTTP ${r.status}`))));
      request.catch(() => requests.delete(key));
      requests.set(key, request);
    }
    request.then((f) => { if (alive) setFailures(f); }).catch(() => { if (alive) setFailures(null); });
    return () => { alive = false; };
  }, [jobName, kind, range]);
  return failures;
}
