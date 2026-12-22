// The same kind of change at Cloudflare, Bunny and Google, measured the same way from the same locations.

import { graphql, timeArgs } from "./graphql";
import { cached, utcMidnight } from "./history";
import { middle } from "./middle";

const DAY = 24 * 60 * 60 * 1000;
const BUNNY_SITE = "https://delay.bunny.chaika.me";

export type Provider = "Cloudflare" | "Bunny" | "Google";
const CHANGES: { title: string; jobs: Partial<Record<Provider, { job: string; what: string }>> }[] = [
  { title: "Update a DNS record", jobs: { Cloudflare: { job: "dns", what: "DNS" }, Bunny: { job: "bunnydns", what: "DNS" }, Google: { job: "googledns", what: "Cloud DNS" } } },
  { title: "Purge a cached file", jobs: { Cloudflare: { job: "purge", what: "Purge by URL" }, Bunny: { job: "bunnypurge", what: "Purge by URL" } } },
  { title: "Change a firewall rule", jobs: { Cloudflare: { job: "waf", what: "WAF custom rule" }, Bunny: { job: "bunnyshieldrule", what: "Shield custom rule" }, Google: { job: "googlearmor", what: "Cloud Armor" } } },
  { title: "Deploy edge code", jobs: { Cloudflare: { job: "worker", what: "Workers" }, Bunny: { job: "bunnyedgescript", what: "Edge Scripting" } } },
];

export interface ProviderChange {
  title: string;
  results: { provider: Provider; what: string; href: string; ms: number; days: number }[];
}

export const comparedJobs = new Set(CHANGES.map((c) => c.jobs.Cloudflare!.job));

/** Quickest first within each change. Figures are the middle of the daily medians over the last seven full days. */
export async function providerChanges(onlyJob?: string): Promise<ProviderChange[]> {
  const to = utcMidnight();
  const all = await cached<ProviderChange[]>(`provider-changes/${to}`, async () => {
    const jobs = CHANGES.flatMap((c) => Object.values(c.jobs).map((j) => j.job));
    const data = await graphql<{ x: { points: { jobName: string; medianRunLength: number | null }[] } }>(
      `{ x: workersDelay(${timeArgs(to - 7 * DAY, to - 1000)}, maxPoints:7, jobName:${JSON.stringify(jobs)}) { points { time jobName medianRunLength } } }`);
    const days = (job: string) => data.x.points.filter((p) => p.jobName === job && p.medianRunLength != null).map((p) => p.medianRunLength!);
    const changes = CHANGES.map((c) => ({
      title: c.title,
      results: (Object.entries(c.jobs) as [Provider, { job: string; what: string }][])
        .map(([provider, { job, what }]) => ({ provider, what, values: days(job), href: provider === "Bunny" ? `${BUNNY_SITE}/job/${job}/` : `/job/${job}/` }))
        .filter((r) => r.values.length)
        .map(({ values, ...r }) => ({ ...r, ms: middle(values), days: values.length }))
        .sort((a, b) => a.ms - b.ms),
    })).filter((c) => c.results.length > 1);
    return changes.length ? changes : null;
  }, 6 * 3600);
  const wanted = onlyJob && CHANGES.find((c) => c.jobs.Cloudflare?.job === onlyJob)?.title;
  return (all ?? []).filter((c) => !onlyJob || c.title === wanted);
}
