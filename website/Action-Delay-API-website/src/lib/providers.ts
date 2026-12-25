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
  results: { provider: ComparedProvider; what: string; href: string; ms: number; days: number }[];
}

/** Quickest first within each change. Figures are the middle of the daily medians over the last seven full days. */
export async function providerChanges(onlyJob?: string): Promise<ProviderChange[]> {
  const to = utcMidnight();
  const all = await cached<ProviderChange[]>(`provider-changes/${SITE.key}/${to}`, async () => {
    const jobs = SAME_CHANGE.flatMap((c) => Object.values(c.jobs).map((j) => j.job));
    const data = await graphql<{ x: { points: { jobName: string; medianRunLength: number | null }[] } }>(
      `{ x: workersDelay(${timeArgs(to - 7 * DAY, to - 1000)}, maxPoints:7, jobName:${JSON.stringify(jobs)}) { points { time jobName medianRunLength } } }`);
    const days = (job: string) => data.x.points.filter((p) => p.jobName === job && p.medianRunLength != null).map((p) => p.medianRunLength!);
    const changes = SAME_CHANGE.map((c) => ({
      title: c.title,
      results: (Object.entries(c.jobs) as [ComparedProvider, { job: string; what: string }][])
        .map(([provider, { job, what }]) => ({ provider, what, values: days(job), href: `${homeOf.get(provider)}/job/${job}/` }))
        .filter((r) => r.values.length)
        .map(({ values, ...r }) => ({ ...r, ms: middle(values), days: values.length }))
        .sort((a, b) => a.ms - b.ms),
    })).filter((c) => c.results.length > 1);
    return changes.length ? changes : null;
  }, 6 * 3600);
  const wanted = onlyJob && SAME_CHANGE.find((c) => c.jobs[HOME]?.job === onlyJob || c.jobs.Fastly?.job === onlyJob)?.title;
  return (all ?? []).filter((c) => !onlyJob || c.title === wanted);
}
