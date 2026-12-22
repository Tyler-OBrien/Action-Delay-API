// Which continent served the requests from one probe region, per time bucket: the REST endpoint behind
// the region chart on /routing. It answers in ~0.2 s because the database does the adding up; asking
// GraphQL for the same numbers means moving every location × city × bucket first (seconds, and megabytes).

const API = 'https://delay.cloudflare.chaika.me/v2/jobs';

export interface RegionPoint { timePeriod: string; region: string; eventCount: number }

const answers = new Map<string, Promise<RegionPoint[]>>();

/** Points for one job and probe region ('NA', 'EU', ...). Kept while the page is open, so going back to a plan is instant. */
export function regionPoints(job: string, region: string, window: { from: number; to: number }, maxPoints: number): Promise<RegionPoint[]> {
  const query = new URLSearchParams({
    StartDateTime: new Date(window.from).toISOString(),
    EndDateTime: new Date(window.to).toISOString(),
    Metrics: 'MedianEdgeResponseLatency', // required by the endpoint, which only counts
    MaxPoints: String(maxPoints),
  });
  const url = `${API}/${job}/locations/region/${region.toLowerCase()}/requestRoutingRegionAnalytics?${query}`;
  let answer = answers.get(url);
  if (!answer) {
    answer = fetch(url).then(async (r) => {
      if (!r.ok) throw new Error(`region routing returned HTTP ${r.status}`);
      return (await r.json())?.data?.points ?? [];
    });
    answers.set(url, answer);
    answer.catch(() => answers.delete(url));
  }
  return answer;
}

/** Share of requests served outside `home` for each key, e.g. a bucket or an hour of the day. */
function shareAbroad<K>(points: RegionPoint[], home: string, keyOf: (time: number) => K): Map<K, number> {
  const sums = new Map<K, { total: number; abroad: number }>();
  for (const p of points) {
    const time = Date.parse(p.timePeriod);
    if (!Number.isFinite(time) || !p.eventCount) continue;
    const key = keyOf(time);
    const sum = sums.get(key) ?? { total: 0, abroad: 0 };
    sum.total += p.eventCount;
    if (p.region !== home) sum.abroad += p.eventCount;
    sums.set(key, sum);
  }
  return new Map([...sums].map(([key, s]) => [key, s.abroad / s.total]));
}

/** The share served from another continent per time bucket, oldest first. */
export function abroadByBucket(points: RegionPoint[], home: string): { times: number[]; shares: number[] } {
  const buckets = [...shareAbroad(points, home, (time) => time)].sort((a, b) => a[0] - b[0]);
  return { times: buckets.map(([time]) => time), shares: buckets.map(([, share]) => share) };
}

/** The same per UTC hour of day (index 0 = 00:00 UTC), every day pooled; null for hours with no requests. */
export function abroadByHour(points: RegionPoint[], home: string): (number | null)[] {
  const hours = shareAbroad(points, home, (time) => new Date(time).getUTCHours());
  return Array.from({ length: 24 }, (_, h) => hours.get(h) ?? null);
}
