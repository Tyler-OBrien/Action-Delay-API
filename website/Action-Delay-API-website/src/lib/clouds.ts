// The checks on /clouds: is each cloud service answering our performance tests right now?

import { graphql, timeArgs } from "./graphql";
import { cached } from "./history";

/** Same share as a delay job needs to count as deployed. */
const WORKING_SHARE = 0.8;
const MINUTE = 60_000;

interface Service { name: string; /** What it is, when the name doesn't say. */ kind?: string; /** Tests whose names start with one of these. */ tests: string[]; /** The test a check links to. */ page: string }

export const CLOUDS: { provider: string; services: Service[] }[] = [
  { provider: "Cloudflare", services: [
    { name: "CDN", tests: ["cloudflare-worker-cached-10kb"], page: "cloudflare-worker-cached-10kb" },
    { name: "Workers", tests: ["cloudflare-worker-uncached-10kb"], page: "cloudflare-worker-uncached-10kb" },
    { name: "R2", kind: "storage", tests: ["cloudflare-r2-"], page: "cloudflare-r2-uncached-10kb" },
    { name: "D1", kind: "database", tests: ["cloudflare-d1-"], page: "cloudflare-d1-enam-worker" },
  ] },
  { provider: "AWS", services: [
    { name: "CloudFront", kind: "CDN", tests: ["aws-cloudfront-"], page: "aws-cloudfront-functions-helloworld" },
    { name: "S3", kind: "storage, US East", tests: ["aws-storage-"], page: "aws-storage-enam-download-10kb" },
    { name: "Lambda", kind: "hosting, US East", tests: ["aws-lambda-"], page: "aws-lambda-uncached-hello-world" },
  ] },
  { provider: "Google Cloud", services: [
    { name: "Cloud CDN", tests: ["googlecloud-cdn-"], page: "googlecloud-cdn-cached-static" },
    { name: "Cloud Storage", kind: "US East", tests: ["googlecloud-storage-"], page: "googlecloud-storage-enam-download-10kb" },
    { name: "Cloud Run", kind: "hosting, US East", tests: ["googlecloud-run-"], page: "googlecloud-run-uncached-hello-world" },
  ] },
  { provider: "Azure", services: [
    { name: "Front Door", kind: "CDN", tests: ["azure-frontdoor-"], page: "azure-frontdoor-cached-static" },
    { name: "Blob Storage", kind: "US East", tests: ["azure-storage-"], page: "azure-storage-enam-download-10kb" },
    { name: "Container Apps", kind: "US East", tests: ["azure-containerapp-"], page: "azure-containerapp-uncached-hello-world" },
  ] },
  { provider: "Vercel", services: [
    { name: "CDN", tests: ["vercel-cached-"], page: "vercel-cached-static" },
  ] },
  { provider: "Bunny", services: [
    { name: "CDN", tests: ["bunny-ssdstorage-cached-10kb"], page: "bunny-ssdstorage-cached-10kb" },
    { name: "Storage", tests: ["bunny-ssdstorage-upload", "bunny-ssdstorage-s3"], page: "bunny-ssdstorage-upload-10kb" },
    { name: "Edge Scripting", tests: ["bunny-scripts-"], page: "bunny-scripts-uncached-10kb" },
    { name: "Database", kind: "US East", tests: ["bunny-database-"], page: "bunny-database-enam-script" },
  ] },
  { provider: "Fastly", services: [
    { name: "Compute", tests: ["fastly-compute-"], page: "fastly-compute-uncached-10kb" },
    { name: "KV", kind: "storage", tests: ["fastly-kv-"], page: "fastly-kv-cached-10kb" },
  ] },
];

/** "AWS S3", and "Google Cloud Run" rather than "Google Cloud Cloud Run". */
export const serviceName = (provider: string, name: string) => `${provider} ${name}`.replace("Cloud Cloud", "Cloud");

export interface Count { jobName: string; outcome: string; count: number }
export interface Check { name: string; kind?: string; page: string; working: boolean | null; worked: number; asked: number }
export interface Cloud { provider: string; checks: Check[] }

/** `recent` is the last ten minutes. A test that runs less often uses `longer`. `working` is null without any answer, so a problem on our side isn't shown as theirs. */
export function cloudChecks(recent: Count[], longer: Count[]): Cloud[] {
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
    checks: services.map(({ name, kind, tests, page }) => {
      let result = tally(recent, tests);
      if (!result.asked) result = tally(longer, tests);
      return { name, kind, page, ...result, working: result.asked ? result.worked / result.asked >= WORKING_SHARE : null };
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

export const cloudHealth = () => cached<CloudHealth>("clouds", async () => {
  const now = Date.now();
  const read = (minutes: number) => `perfProbes(${timeArgs(now - minutes * MINUTE, now)}, maxPoints:1) { points { jobName outcome count } }`;
  const data = await graphql<Record<"recent" | "longer", { points: Count[] }>>(`{ recent: ${read(10)} longer: ${read(25)} }`);
  return data.longer.points.length ? { at: new Date(now).toISOString(), clouds: cloudChecks(data.recent.points, data.longer.points) } : null;
}, 60);
