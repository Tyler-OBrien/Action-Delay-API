// The checks on /clouds: is each cloud service answering our performance tests right now?

import { graphql, timeArgs } from "./graphql";
import { cached } from "./history";
import { API_URL } from "./site";
import type { GetJobs } from "../../models/cloudflare/job";

/** Same share as a delay job needs to count as deployed. */
const WORKING_SHARE = 0.8;
const MINUTE = 60_000;

interface Service {
  name: string;
  /** What it is when the name doesn't say, and where it runs. R2 and D1 have more regions: this is the one of the linked test, the tick counts them all. */
  about: string;
  /** Tests whose names start with one of these decide the tick. */
  tests: string[];
  /** The test a check links to, and whose response time it shows. */
  page: string;
}

export const CLOUDS: { provider: string; services: Service[] }[] = [
  { provider: "Cloudflare", services: [
    { name: "CDN", about: "worldwide", tests: ["cloudflare-worker-cached-"], page: "cloudflare-worker-cached-10kb" },
    { name: "Workers", about: "worldwide", tests: ["cloudflare-worker-uncached-", "cloudflare-python-worker-", "cloudflare-workerassets-", "cloudflare-pages-"], page: "cloudflare-worker-uncached-10kb" },
    { name: "KV", about: "storage, worldwide", tests: ["cloudflare-kv-"], page: "cloudflare-kv-cached-10kb" },
    { name: "R2", about: "storage, US East", tests: ["cloudflare-r2-"], page: "cloudflare-r2-enam-download-10kb" },
    { name: "D1", about: "database, US East", tests: ["cloudflare-d1-"], page: "cloudflare-d1-enam-worker" },
    { name: "Durable Objects", about: "storage, worldwide", tests: ["cloudflare-durableobjects-"], page: "cloudflare-durableobjects-sqlite-upload-10kb" },
    { name: "Containers", about: "hosting, US", tests: ["cloudflare-containers-"], page: "cloudflare-containers-uncached-hello-world" },
  ] },
  { provider: "AWS", services: [
    { name: "CloudFront", about: "CDN, worldwide", tests: ["aws-cloudfront-"], page: "aws-cloudfront-functions-helloworld" },
    { name: "S3", about: "storage, US East", tests: ["aws-storage-"], page: "aws-storage-enam-download-10kb" },
    { name: "Lambda", about: "hosting, US East", tests: ["aws-lambda-"], page: "aws-lambda-uncached-hello-world" },
  ] },
  { provider: "Google Cloud", services: [
    { name: "Cloud CDN", about: "worldwide", tests: ["googlecloud-cdn-"], page: "googlecloud-cdn-cached-static" },
    { name: "Cloud Storage", about: "US East", tests: ["googlecloud-storage-"], page: "googlecloud-storage-enam-download-10kb" },
    { name: "Cloud Run", about: "hosting, US East", tests: ["googlecloud-run-"], page: "googlecloud-run-uncached-hello-world" },
    { name: "Cloud SQL", about: "database, US Central", tests: ["googlecloud-sql-"], page: "googlecloud-sql-uncached-hello-world" },
  ] },
  { provider: "Azure", services: [
    { name: "Front Door", about: "CDN, worldwide", tests: ["azure-frontdoor-"], page: "azure-frontdoor-cached-static" },
    { name: "Blob Storage", about: "US East", tests: ["azure-storage-"], page: "azure-storage-enam-download-10kb" },
    { name: "Container Apps", about: "hosting, US East", tests: ["azure-containerapp-"], page: "azure-containerapp-uncached-hello-world" },
  ] },
  { provider: "Vercel", services: [
    { name: "CDN", about: "worldwide", tests: ["vercel-cached-"], page: "vercel-cached-static" },
    { name: "Edge Functions", about: "worldwide", tests: ["vercel-functions-"], page: "vercel-functions-uncached-10kb" },
  ] },
  { provider: "Bunny", services: [
    { name: "CDN", about: "worldwide", tests: ["bunny-ssdstorage-cached-", "bunny-ssdstorage-uncached-", "bunny-highvolume-"], page: "bunny-ssdstorage-cached-10kb" },
    { name: "Storage", about: "Europe", tests: ["bunny-ssdstorage-upload", "bunny-ssdstorage-s3"], page: "bunny-ssdstorage-s3download-10kb" },
    { name: "Edge Scripting", about: "worldwide", tests: ["bunny-scripts-"], page: "bunny-scripts-uncached-10kb" },
    { name: "Database", about: "US East", tests: ["bunny-database-"], page: "bunny-database-enam-script" },
  ] },
  { provider: "Fastly", services: [
    { name: "Compute", about: "worldwide", tests: ["fastly-compute-"], page: "fastly-compute-uncached-10kb" },
    { name: "KV", about: "storage, worldwide", tests: ["fastly-kv-"], page: "fastly-kv-cached-10kb" },
  ] },
  { provider: "Others", services: [
    { name: "Backblaze B2", about: "storage, US West", tests: ["backblaze-b2-"], page: "backblaze-b2-wnam-download-10kb" },
    { name: "Tigris", about: "storage, worldwide", tests: ["fly-tigris-"], page: "fly-tigris-download-10kb" },
    { name: "Turso", about: "database, US East", tests: ["turso-db-"], page: "turso-db-enam-worker" },
  ] },
];

/** "AWS S3", "Google Cloud Run" rather than "Google Cloud Cloud Run", and just "Turso". */
export const serviceName = (provider: string, name: string) => (provider === "Others" ? name : `${provider} ${name}`.replace("Cloud Cloud", "Cloud"));

export interface Count { jobName: string; outcome: string; count: number; medianResponseLatency?: number | null }
export interface Check { name: string; about: string; page: string; working: boolean | null; worked: number; asked: number; /** Milliseconds. */ latency: number | null; /** When one of its tests last ran. */ checkedAt: string | null }
export interface Cloud { provider: string; checks: Check[] }

/** `recent` is the last ten minutes. A test that runs less often uses `longer`. `working` is null without any answer, so a problem on our side isn't shown as theirs. */
export function cloudChecks(recent: Count[], longer: Count[], lastRuns = new Map<string, string>()): Cloud[] {
  const tally = (counts: Count[], tests: string[]) => {
    let worked = 0, failed = 0;
    for (const c of counts) {
      if (!tests.some((test) => c.jobName.startsWith(test))) continue;
      if (c.outcome === "deployed") worked += c.count;
      // The other outcomes are problems of our own probes.
      else if (c.outcome === "upstream_status" || c.outcome === "upstream_timeout") failed += c.count;
    }
    return { worked, asked: worked + failed };
  };
  return CLOUDS.map(({ provider, services }) => ({
    provider,
    checks: services.map(({ name, about, tests, page }) => {
      let result = tally(recent, tests);
      if (!result.asked) result = tally(longer, tests);
      const answered = (counts: Count[]) => counts.find((c) => c.jobName === page && c.outcome === "deployed")?.medianResponseLatency;
      const runs = [...lastRuns].filter(([job]) => tests.some((test) => job.startsWith(test))).map(([, time]) => time);
      return {
        name, about, page, ...result,
        working: result.asked ? result.worked / result.asked >= WORKING_SHARE : null,
        latency: answered(recent) ?? answered(longer) ?? null,
        checkedAt: runs.sort().at(-1) ?? null,
      };
    }),
  }));
}

const STEP = 10 * MINUTE;

export interface Problem { service: string; from: string; to: string }

/** The times a service was below the share, newest first. `points` are counts per ten minutes. */
export function cloudProblems(points: (Count & { time: string })[]): Problem[] {
  const problems: Problem[] = [];
  const open = new Map<string, Problem>();
  const steps = Map.groupBy(points, (p) => Date.parse(p.time));
  for (const [time, counts] of [...steps].sort(([a], [b]) => a - b)) {
    for (const { provider, checks } of cloudChecks(counts, [])) for (const { name, working } of checks) {
      const service = serviceName(provider, name);
      if (working) open.delete(service);
      if (working !== false) continue;
      const to = new Date(time + STEP).toISOString();
      const same = open.get(service);
      if (same) same.to = to;
      else {
        const problem = { service, from: new Date(time).toISOString(), to };
        open.set(service, problem);
        problems.push(problem);
      }
    }
  }
  return problems.reverse();
}

/** Null when it can't be read. */
export const recentProblems = () => cached<Problem[]>("clouds-problems", async () => {
  // Full steps only: the one in progress is what the checks show.
  const to = Math.floor(Date.now() / STEP) * STEP;
  const data = await graphql<{ day: { points: (Count & { time: string })[] } }>(
    `{ day: perfProbes(${timeArgs(to - 24 * 60 * MINUTE, to - 1000)}, maxPoints:144) { points { time jobName outcome count } } }`);
  return data.day.points.length ? cloudProblems(data.day.points) : null;
});

export interface CloudHealth { at: string; clouds: Cloud[] }

// A deploy can still find what the last version saved: change the 2 when the shape changes.
export const cloudHealth = () => cached<CloudHealth>("clouds/2", async () => {
  const now = Date.now();
  const read = (minutes: number) => `perfProbes(${timeArgs(now - minutes * MINUTE, now)}, maxPoints:1) { points { jobName outcome count medianResponseLatency } }`;
  const [data, lastRuns] = await Promise.all([
    graphql<Record<"recent" | "longer", { points: Count[] }>>(`{ recent: ${read(10)} longer: ${read(25)} }`),
    // The page is fine without these.
    fetch(`${API_URL}/v2/jobs/type/Perf`, { signal: AbortSignal.timeout(4000) })
      .then(async (r) => new Map(((await r.json()) as GetJobs).data.map((job) => [job.internalJobName, String(job.currentRunTime)])))
      .catch(() => undefined),
  ]);
  return data.longer.points.length ? { at: new Date(now).toISOString(), clouds: cloudChecks(data.recent.points, data.longer.points, lastRuns) } : null;
}, 60);
