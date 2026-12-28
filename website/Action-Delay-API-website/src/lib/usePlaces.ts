// The figures of lib/places.ts for the range chosen on the page, shared by every section that shows them.

import { useEffect, useState } from 'preact/hooks';
import { specWindow, useSharedRange } from './jobInsights';
import type { JobKind, PlaceTime } from './places';
import { DEFAULT_RANGE, rangeWords } from './timeRange';

const requests = new Map<string, Promise<PlaceTime[]>>();

function read(kind: JobKind, job: string, from: number, to: number): Promise<PlaceTime[]> {
  // To the minute, so sections that ask a moment apart share one request.
  const minute = (ms: number) => Math.floor(ms / 60_000) * 60_000;
  const url = `/api/places?kind=${kind}&job=${encodeURIComponent(job)}&from=${minute(from)}&to=${minute(to)}`;
  let request = requests.get(url);
  if (!request) {
    request = fetch(url).then(async (r) => (r.ok ? (await r.json()).places : r.status === 404 ? [] : Promise.reject(new Error(`HTTP ${r.status}`))));
    request.catch(() => requests.delete(url));
    requests.set(url, request);
  }
  return request;
}

/** Nothing is read without a `jobName`. `initial` is the last 24 hours, already in the page. While a new range loads, the old figures stay with `loading` set. */
export function usePlaces(jobName: string | null, kind: JobKind, initial: PlaceTime[] | null) {
  const range = useSharedRange();
  const [state, setState] = useState({ places: initial, label: rangeWords(DEFAULT_RANGE), loading: false, failed: false });
  useEffect(() => {
    if (!jobName) return;
    const label = rangeWords(range);
    if (initial && 'preset' in range && range.preset === DEFAULT_RANGE.preset) {
      setState({ places: initial, label, loading: false, failed: false });
      return;
    }
    let alive = true;
    setState((before) => ({ ...before, loading: true }));
    const { from, to } = specWindow(range);
    read(kind, jobName, Date.parse(from), Date.parse(to))
      .then((places) => { if (alive) setState({ places, label, loading: false, failed: false }); })
      .catch(() => { if (alive) setState((before) => ({ ...before, loading: false, failed: true })); });
    return () => { alive = false; };
  }, [jobName, kind, range]);
  return state;
}
