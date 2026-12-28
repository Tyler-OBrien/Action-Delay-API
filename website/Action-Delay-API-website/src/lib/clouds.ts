// The checks on /clouds: does each cloud service answer our tests right now?
//
// Tests go by their own name, and "dns:" is a DNS job's questions to the provider's name servers.

import { graphql, timeArgs } from "./graphql";
import { cached } from "./history";
import { API_URL } from "./site";
import type { GetJobs } from "../../models/cloudflare/job";

/** Same share as a delay job needs to count as deployed. */
const WORKING_SHARE = 0.8;
const MINUTE = 60_000;

interface Service {
  name: string;
  /** What it is when the name doesn't say, and where it runs. */
  about: string;
  /** The tests behind the tick. All of them have to work. One that ends in "-" stands for every test that starts with it. */
  tests: string[];
  /** The test the name links to, and whose response time is shown. */
  page: string;
}

const dns = (name: string, about: string, ...jobs: string[]): Service => ({ name, about, tests: jobs.map((job) => `dns:${job}`), page: `dns:${jobs[0]}` });

export const CLOUDS: { provider: string; services: Service[] }[] = [
  { provider: "Cloudflare", services: [
    { name: "CDN", about: "worldwide", tests: ["cloudflare-worker-cached-", "cloudflare-cdn-"], page: "cloudflare-worker-cached-10kb" },
    { name: "Workers", about: "worldwide", tests: ["cloudflare-worker-uncached-", "cloudflare-python-worker-", "cloudflare-workerassets-", "cloudflare-pages-", "cloudflare-secretsstore-"], page: "cloudflare-worker-uncached-10kb" },
    { name: "KV", about: "storage, worldwide", tests: ["cloudflare-kv-"], page: "cloudflare-kv-cached-10kb" },
    { name: "R2", about: "storage, 6 regions", tests: ["cloudflare-r2-"], page: "cloudflare-r2-enam-download-10kb" },
    { name: "D1", about: "database, 6 regions", tests: ["cloudflare-d1-"], page: "cloudflare-d1-enam-worker" },
    { name: "Durable Objects", about: "storage, worldwide", tests: ["cloudflare-durableobjects-"], page: "cloudflare-durableobjects-sqlite-upload-10kb" },
    { name: "Containers", about: "hosting, US", tests: ["cloudflare-containers-"], page: "cloudflare-containers-uncached-hello-world" },
    dns("DNS", "worldwide", "dns", "dnsfree"),
  ] },
  { provider: "AWS", services: [
    { name: "CloudFront", about: "CDN, worldwide", tests: ["aws-cloudfront-"], page: "aws-cloudfront-cached-static" },
    { name: "S3", about: "storage, US East", tests: ["aws-storage-"], page: "aws-storage-enam-download-10kb" },
    { name: "Lambda", about: "hosting, US East", tests: ["aws-lambda-"], page: "aws-lambda-uncached-hello-world" },
    { name: "DynamoDB", about: "database, US East", tests: ["aws-dynamodb-"], page: "aws-dynamodb-enam-lambda" },
    { name: "Aurora DSQL", about: "database, US East", tests: ["aws-dsql-"], page: "aws-dsql-enam-lambda" },
    dns("Route 53", "DNS, worldwide", "awsdns"),
  ] },
  { provider: "Google Cloud", services: [
    { name: "Cloud CDN", about: "worldwide", tests: ["googlecloud-cdn-"], page: "googlecloud-cdn-cached-static" },
    { name: "Cloud Storage", about: "US East", tests: ["googlecloud-storage-"], page: "googlecloud-storage-enam-download-10kb" },
    { name: "Cloud Run", about: "hosting, US East", tests: ["googlecloud-run-"], page: "googlecloud-run-uncached-hello-world" },
    { name: "Cloud SQL", about: "database, US Central", tests: ["googlecloud-sql-"], page: "googlecloud-sql-uncached-hello-world" },
    dns("Cloud DNS", "worldwide", "googledns"),
  ] },
  { provider: "Azure", services: [
    { name: "Front Door", about: "CDN, worldwide", tests: ["azure-frontdoor-"], page: "azure-frontdoor-cached-static" },
    { name: "Blob Storage", about: "US East", tests: ["azure-storage-"], page: "azure-storage-enam-download-10kb" },
    { name: "Container Apps", about: "hosting, US East", tests: ["azure-containerapp-"], page: "azure-containerapp-uncached-hello-world" },
    { name: "Cosmos DB", about: "database, US East", tests: ["azure-cosmosdb-"], page: "azure-cosmosdb-enam-containerapp" },
    dns("DNS", "worldwide", "azuredns"),
  ] },
  { provider: "Vercel", services: [
    { name: "CDN", about: "worldwide", tests: ["vercel-cached-"], page: "vercel-cached-static" },
    { name: "Edge Functions", about: "worldwide", tests: ["vercel-functions-"], page: "vercel-functions-uncached-10kb" },
    dns("DNS", "worldwide", "verceldns"),
  ] },
  { provider: "Bunny", services: [
    { name: "CDN", about: "worldwide", tests: ["bunny-ssdstorage-cached-", "bunny-ssdstorage-uncached-", "bunny-highvolume-"], page: "bunny-ssdstorage-cached-10kb" },
    { name: "Storage", about: "Europe", tests: ["bunny-ssdstorage-upload-", "bunny-ssdstorage-s3upload-", "bunny-ssdstorage-s3download-"], page: "bunny-ssdstorage-s3download-10kb" },
    { name: "Edge Scripting", about: "worldwide", tests: ["bunny-scripts-"], page: "bunny-scripts-uncached-10kb" },
    { name: "Database", about: "US East", tests: ["bunny-database-"], page: "bunny-database-enam-script" },
    dns("DNS", "worldwide", "bunnydns"),
  ] },
  { provider: "Fastly", services: [
    { name: "CDN", about: "worldwide", tests: ["fastly-cdn-"], page: "fastly-cdn-cached-static" },
    { name: "Compute", about: "worldwide", tests: ["fastly-compute-"], page: "fastly-compute-uncached-10kb" },
    { name: "KV", about: "storage, worldwide", tests: ["fastly-kv-"], page: "fastly-kv-cached-10kb" },
    { name: "Object Storage", about: "US East", tests: ["fastly-storage-"], page: "fastly-storage-enam-download-10kb" },
  ] },
  { provider: "Others", services: [
    { name: "Backblaze B2", about: "storage, US West", tests: ["backblaze-b2-"], page: "backblaze-b2-wnam-download-10kb" },
    { name: "Tigris", about: "storage, worldwide", tests: ["fly-tigris-"], page: "fly-tigris-download-10kb" },
    { name: "Xenyth", about: "storage, US East", tests: ["xenyth-os-"], page: "xenyth-os-iad-download-10kb" },
    { name: "Turso", about: "database, US East", tests: ["turso-db-"], page: "turso-db-enam-worker" },
    dns("Vultr DNS", "worldwide", "vultrdns"),
    dns("GoDaddy DNS", "worldwide", "godaddydns"),
  ] },
];

const REGIONS = ["enam", "wnam", "weur", "eeur", "apac", "oc"];
/** What to call the part of a service that fails. The first match counts. */
const PARTS: [RegExp, string][] = [
  [/-enam-/, "US East"], [/-wnam-/, "US West"], [/-weur-/, "Western Europe"], [/-eeur-/, "Eastern Europe"], [/-apac-/, "Asia"], [/-oc-/, "Oceania"],
  [/-(s3)?upload-/, "writes"], [/-read-replicas/, "read replicas"], [/-python-/, "Python"], [/-hello-world-go$/, "Go"], [/-workerassets-/, "static assets"], [/-pages-/, "Pages"], [/-secretsstore-/, "Secrets Store"], [/-cloudfront-functions-/, "Functions"],
  [/^dns:dnsfree/, "Free plan"],
];
const partOf = (test: string) => PARTS.find(([pattern]) => pattern.test(test))?.[1];

/** "AWS S3", "Google Cloud Run" rather than "Google Cloud Cloud Run", and just "Turso". */
export const serviceName = (provider: string, name: string) => (provider === "Others" ? name : `${provider} ${name}`.replace("Cloud Cloud", "Cloud"));
/** "US West", "US West and Asia", "US West, Asia and 2 more". */
export const partNames = (parts: string[]) => (parts.length > 3 ? `${parts.slice(0, 2).join(", ")} and ${parts.length - 2} more` : parts.join(", ").replace(/, ([^,]*)$/, " and $1"));

export interface Count { jobName: string; outcome: string; count: number; medianResponseLatency?: number | null }
export interface Check {
  name: string; about: string; href: string; working: boolean | null;
  /** The parts that fail, when others of the service don't. */ failing: string[];
  /** Requests: of the tests that fail if there are any, otherwise of all. */ worked: number; asked: number;
  /** Milliseconds. */ latency: number | null;
  /** When one of its tests last ran. */ checkedAt: string | null;
}
export interface Cloud { provider: string; checks: Check[] }

/** Whether a service's list of tests has this one. */
const has = (tests: string[], job: string) => tests.some((test) => (test.endsWith("-") ? job.startsWith(test) : job === test));
// The other outcomes are problems of our own probes.
const FAILED = new Set(["upstream_status", "upstream_timeout"]);

interface Result { test: string; worked: number; asked: number; fails: boolean }

/** Per test of a service. Without any answer a test isn't in it, so a problem on our side isn't shown as theirs. */
function results(tests: string[], ...windows: Count[][]): Result[] {
  const found = new Map<string, Result>();
  for (const counts of windows) {
    const here = new Map<string, Result>();
    for (const { jobName: test, outcome, count } of counts) {
      if (!has(tests, test) || (outcome !== "deployed" && !FAILED.has(outcome))) continue;
      const result = here.get(test) ?? { test, worked: 0, asked: 0, fails: false };
      result.asked += count;
      if (outcome === "deployed") result.worked += count;
      here.set(test, result);
    }
    for (const [test, result] of here) if (!found.has(test)) found.set(test, { ...result, fails: result.worked / result.asked < WORKING_SHARE });
  }
  return [...found.values()];
}

/** The names of the failing parts. None when they have no name, or when it's everything there is. */
function failingParts(all: Result[]): string[] {
  const parts = [...new Set(all.filter((r) => r.fails).map((r) => partOf(r.test)))];
  return parts.includes(undefined) || parts.length === new Set(all.map((r) => partOf(r.test))).size ? [] : (parts as string[]);
}

const median = (values: number[]) => (values.length ? values.sort((a, b) => a - b)[Math.floor((values.length - 1) / 2)] : null);

const hrefOf = (page: string) => (page.startsWith("dns:") ? `/job/${page.slice(4)}/` : `/perf/${page}/`);

/** `recent` is the last ten minutes. A test that runs less often uses `longer`. */
export function cloudChecks(recent: Count[], longer: Count[], lastRuns = new Map<string, string>()): Cloud[] {
  // An answer can come in two parts, when the window crosses one of the proxy's buckets: the bigger one counts.
  const answered = (counts: Count[], test: string) =>
    counts.filter((c) => c.jobName === test && c.outcome === "deployed" && c.medianResponseLatency != null).sort((a, b) => b.count - a.count)[0]?.medianResponseLatency;
  return CLOUDS.map(({ provider, services }) => ({
    provider,
    checks: services.map(({ name, about, tests, page }) => {
      const all = results(tests, recent, longer);
      const failing = all.filter((r) => r.fails);
      const shown = failing.length ? failing : all;
      // The same test in each region it runs in.
      const pages = [...new Set(REGIONS.map((region) => page.replace("-enam-", `-${region}-`)))];
      const runs = [...lastRuns].filter(([job]) => has(tests, job)).map(([, time]) => time);
      return {
        name, about, href: hrefOf(page),
        working: all.length ? !failing.length : null,
        failing: failingParts(all),
        worked: shown.reduce((sum, r) => sum + r.worked, 0),
        asked: shown.reduce((sum, r) => sum + r.asked, 0),
        latency: median(pages.map((test) => answered(recent, test) ?? answered(longer, test)).filter((ms) => ms != null)),
        checkedAt: runs.sort().at(-1) ?? null,
      };
    }),
  }));
}

const STEP = 10 * MINUTE;

export interface Problem { service: string; parts: string[]; from: string; to: string }

/** The times a service had a failing test, newest first. `points` are counts per ten minutes. */
export function cloudProblems(points: (Count & { time: string })[]): Problem[] {
  const problems: Problem[] = [];
  const steps = [...Map.groupBy(points, (p) => Date.parse(p.time))].sort(([a], [b]) => a - b);
  for (const { provider, services } of CLOUDS) for (const { name, tests } of services) {
    let open: Problem | null = null;
    // It lasts until each of these has worked again. Some don't run in every step.
    const waiting = new Set<string>();
    for (const [time, counts] of steps) {
      const all = results(tests, counts);
      for (const r of all) if (!r.fails) waiting.delete(r.test);
      if (!waiting.size) open = null;
      const failing = all.filter((r) => r.fails);
      if (!failing.length) continue;
      if (!open) problems.push(open = { service: serviceName(provider, name), parts: [], from: new Date(time).toISOString(), to: "" });
      open.to = new Date(time + STEP).toISOString();
      open.parts = [...new Set([...open.parts, ...failingParts(all)])];
      for (const r of failing) waiting.add(r.test);
    }
  }
  return problems.sort((a, b) => b.from.localeCompare(a.from));
}

const DNS_JOBS = CLOUDS.flatMap((c) => c.services.flatMap((s) => s.tests)).filter((test) => test.startsWith("dns:")).map((test) => test.slice(4));

/** Both kinds of tests in one query, and their counts under the names used here. */
function query(name: string, from: number, to: number, points: number, fields: string) {
  const range = `${timeArgs(from, to)}, maxPoints:${points}`;
  return `${name}Perf: perfProbes(${range}) { points { ${fields} medianResponseLatency } }
    ${name}Dns: workersDelayProbes(${range}, jobName:${JSON.stringify(DNS_JOBS)}) { points { ${fields} medianResponseLatency } }`;
}
type Answer<T> = Record<string, { points: T[] }>;
const counts = <T extends Count>(data: Answer<T>, name: string): T[] =>
  Object.entries({ Perf: "", Dns: "dns:" }).flatMap(([kind, prefix]) => data[name + kind].points.map((p) => ({ ...p, jobName: prefix + p.jobName })));

/** Null when it can't be read. */
export const recentProblems = () => cached<Problem[]>("clouds-problems/3", async () => {
  // Full steps only: the one in progress is what the checks show.
  const to = Math.floor(Date.now() / STEP) * STEP;
  const day = counts(await graphql<Answer<Count & { time: string }>>(`{ ${query("day", to - 24 * 60 * MINUTE, to - 1000, 144, "time jobName outcome count")} }`), "day");
  return day.length ? cloudProblems(day) : null;
});

export interface CloudHealth { at: string; clouds: Cloud[] }

// A deploy can still find what the last version saved: change the 4 when the shape changes.
export const cloudHealth = () => cached<CloudHealth>("clouds/4", async () => {
  const now = Date.now();
  // The page is fine without the times of the last runs.
  const runsOf = (type: string, prefix = "") =>
    fetch(`${API_URL}/v2/jobs/type/${type}`, { signal: AbortSignal.timeout(4000) })
      .then(async (r) => ((await r.json()) as GetJobs).data.map((job) => [prefix + job.internalJobName, String(job.currentRunTime)] as const))
      .catch(() => []);
  const [data, ...runs] = await Promise.all([
    graphql<Answer<Count>>(`{ ${query("recent", now - 10 * MINUTE, now, 1, "jobName outcome count")} ${query("longer", now - 35 * MINUTE, now, 1, "jobName outcome count")} }`),
    runsOf("Perf"),
    ...["Cloudflare", "AWS", "Google", "Azure", "Vercel", "Bunny", "Vultr", "GoDaddy"].map((provider) => runsOf(`${provider}Delay`, "dns:")),
  ]);
  const longer = counts(data, "longer");
  return longer.length ? { at: new Date(now).toISOString(), clouds: cloudChecks(counts(data, "recent"), longer, new Map(runs.flat())) } : null;
}, 60);
