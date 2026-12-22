// A week of daily figures for a job, read on the server so they're in the page's HTML: charts are drawn in the
// browser, so without this a crawler, the Markdown version or a visitor without JavaScript gets no history.

import { formatDuration } from "./duration";
import { edgeCache } from "./servedFromServer";
import { API_URL } from "./site";
import type { QuickStats } from "../../models/cloudflare/quickstat";

export interface DayRow {
  /** Midnight UTC, ISO. */
  day: string;
  median: number;
  min: number | null;
  max: number | null;
}

const DAY = 24 * 60 * 60 * 1000;
const DAYS = 7;

export const utcMidnight = (now = Date.now()) => Math.floor(now / DAY) * DAY;

/** "Sun, 21 Dec", in UTC like the buckets are. */
export const dayLabel = (day: string) =>
  new Date(day).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

/** Reads JSON through the edge cache, for five minutes by default. `read` returns null when there's nothing worth keeping. */
export async function cached<T>(key: string, read: () => Promise<T | null>, seconds = 300): Promise<T | null> {
  const cache = edgeCache();
  const request = new Request(`https://cache.internal/${key}`);
  const hit = await cache?.match(request).catch(() => undefined);
  if (hit) return hit.json();
  const value = await read().catch((error) => {
    console.warn(`${key}: ${error instanceof Error ? error.message : error}`);
    return null;
  });
  if (value !== null) {
    await cache?.put(request, new Response(JSON.stringify(value), { headers: { "cache-control": `public, s-maxage=${seconds}` } })).catch(() => undefined);
  }
  return value;
}

/** The last seven full days, oldest first. Empty when the API has nothing or can't be reached. */
export async function dailyHistory(jobName: string, kind: "job" | "perf" | "ai"): Promise<DayRow[]> {
  // Perf and AI jobs record latency only; their run length is empty or a constant.
  const metric = kind === "job" ? "RunLength" : "ApiResponseLatency";
  const to = utcMidnight();
  const segment = encodeURIComponent(jobName);
  const rows = await cached<DayRow[]>(`history/${kind}/${segment}/${to}`, async () => {
    const query = new URLSearchParams({
      // A day early: the API's first bucket leaves runs out, so its figures are wrong. It's dropped below.
      StartDateTime: new Date(to - (DAYS + 1) * DAY).toISOString(),
      EndDateTime: new Date(to).toISOString(),
      Metrics: ["Median", "Min", "Max"].map((op) => op + metric).join(","),
      MaxPoints: "10",
    });
    const response = await fetch(`${API_URL}/v2/jobs/${segment}/analytics?${query}`, { signal: AbortSignal.timeout(4000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = (await response.json()).data;
    // The API picks the bucket width. Anything but days would be mislabelled.
    if (data?.groupByMinutesInterval !== 1440) return null;
    const list = data.points
      .filter((p: any) => !p.undeployed && Date.parse(p.timePeriod) >= to - DAYS * DAY && Date.parse(p.timePeriod) < to && p[`median${metric}`] != null)
      .map((p: any) => ({ day: p.timePeriod, median: p[`median${metric}`], min: p[`min${metric}`] ?? null, max: p[`max${metric}`] ?? null }));
    return list.length ? list : null;
  });
  return rows ?? [];
}

/** Medians over 1, 30 and 90 days for every perf test or AI model. The API's per-job version has none for these. */
export async function typicalTimes(type: "perf" | "ai"): Promise<QuickStats[]> {
  const rows = await cached<QuickStats[]>(`typical/${type}`, async () => {
    const response = await fetch(`${API_URL}/v1/quick/QuickAnalytics/type/${type}`, { signal: AbortSignal.timeout(4000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return ((await response.json()) as QuickStats[]).filter((row) => row.period.startsWith("Last "));
  });
  return rows ?? [];
}

/** A page description with a dated figure, which stays true however late a search engine shows it. */
export function withLatestMedian(description: string | undefined, history: DayRow[]): string {
  const text = (description ?? "").trim();
  const last = history.at(-1);
  if (!last) return text;
  const sentence = `Median ${formatDuration(last.median)} on ${dayLabel(last.day)}.`;
  return text ? `${text}${/[.!?]$/.test(text) ? "" : "."} ${sentence}` : sentence;
}
