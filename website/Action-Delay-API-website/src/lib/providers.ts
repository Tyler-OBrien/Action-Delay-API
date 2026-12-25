// The same kind of change at each provider, measured the same way from the same locations.

import { SAME_CHANGE, SITES, type ComparedProvider } from "../data/sites";
import { graphql, timeArgs } from "./graphql";
import { cached, utcMidnight } from "./history";
import { middle } from "./middle";
import { SITE } from "./provider";

const DAY = 24 * 60 * 60 * 1000;
const HOME = SITE.provider;
const homeOf = new Map<ComparedProvider, string>(SITES.map((site) => [site.provider, site.key === SITE.key ? "" : site.url]));
homeOf.set("Fastly", homeOf.get("Cloudflare")!);

export interface ProviderChange {
  title: string;
  /** `days` is how many full days the figure covers; 0 is a job that started today, so far. */
  results: { provider: ComparedProvider; what: string; href: string; ms: number; days: number }[];
}
interface Point { jobName: string; medianRunLength: number | null }

/** Quickest first within each change. A job's figure is the middle of its daily medians, or today's until it has a full day. */
export function compareChanges(week: Point[], today: Point[]): ProviderChange[] {
  const of = (points: Point[], job: string) => points.filter((p) => p.jobName === job && p.medianRunLength != null).map((p) => p.medianRunLength!);
  return SAME_CHANGE.map((c) => ({
    title: c.title,
    results: (Object.entries(c.jobs) as [ComparedProvider, { job: string; what: string }][]).flatMap(([provider, { job, what }]) => {
      const days = of(week, job), values = days.length ? days : of(today, job);
      return values.length ? [{ provider, what, href: `${homeOf.get(provider)}/job/${job}/`, ms: middle(values), days: days.length }] : [];
    }).sort((a, b) => a.ms - b.ms),
  })).filter((c) => c.results.length > 1);
}

/** The last seven full days, plus today for jobs newer than that. */
export async function providerChanges(onlyJob?: string): Promise<ProviderChange[]> {
  const to = utcMidnight();
  const all = await cached<ProviderChange[]>(`same-change/${SITE.key}/${to}`, async () => {
    const jobs = JSON.stringify(SAME_CHANGE.flatMap((c) => Object.values(c.jobs).map((j) => j.job)));
    const read = (from: number, until: number, points: number) => `workersDelay(${timeArgs(from, until)}, maxPoints:${points}, jobName:${jobs}) { points { time jobName medianRunLength } }`;
    const data = await graphql<Record<"week" | "today", { points: Point[] }>>(
      `{ week: ${read(to - 7 * DAY, to - 1000, 7)} today: ${read(to, to + DAY - 1000, 1)} }`);
    const changes = compareChanges(data.week.points, data.today.points);
    return changes.length ? changes : null;
  }, 1800);
  const wanted = onlyJob && SAME_CHANGE.find((c) => c.jobs[HOME]?.job === onlyJob || c.jobs.Fastly?.job === onlyJob)?.title;
  return (all ?? []).filter((c) => !onlyJob || c.title === wanted);
}
