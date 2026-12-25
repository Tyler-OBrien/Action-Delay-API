// What the agent-facing files need from the API: the jobs the site shows, read the way the pages read them.

import { HIDDEN_JOBS } from "../../data/jobCategories";
import { DELAY_TYPE, HAS_PERF, isMain, ownPerfTest } from "../provider";
import { API_URL, SITE_URL } from "../site";

export interface ApiJob {
  jobName: string;
  internalJobName: string;
  jobType: string;
  jobDescription?: string;
  lastRunTime?: string;
  lastRunLengthMs?: number;
  lastRunStatus?: string;
  currentRunTime?: string;
  currentRunLengthMs?: number;
  currentRunStatus?: string;
  predictedRunTime?: string;
}

export interface ApiLocation {
  locationName: string;
  friendlyLocationName?: string;
  friendlyRegionName?: string;
  provider?: string;
  asn?: number;
  iata?: string;
  enabled?: boolean;
  coloFriendlyLocationName?: string;
}

export type JobKind = "delay" | "perf" | "ai";

/** Reads one API path. Throws with the API's own message when it answers an error. */
export async function api<T = any>(path: string): Promise<T> {
  const response = await fetch(`${API_URL}/${path}`, { headers: { accept: "application/json" } });
  const body: any = await response.json().catch(() => null);
  if (!response.ok || body === null) throw new Error(body?.error?.message ?? `The API answered ${response.status}.`);
  return body as T;
}

/** A job's name in an API path. AI models have slashes in their names. */
export const jobSegment = (name: string) => encodeURIComponent(name);

export function kindOf(job: { jobType: string }): JobKind {
  const type = job.jobType.toLowerCase();
  return type === "perf" ? "perf" : type === "ai" ? "ai" : "delay";
}

/** The page for a job: /job/ for delay jobs, /perf/ for performance tests, /ai/ for models. */
export function jobPath(job: { jobType: string; internalJobName: string }): string {
  const kind = kindOf(job);
  return `/${kind === "delay" ? "job" : kind}/${job.internalJobName}/`;
}
export const jobUrl = (job: { jobType: string; internalJobName: string }) => `${SITE_URL}${jobPath(job)}`;

/** The name as the pages show it. */
export const displayName = (job: ApiJob) => job.jobName.replaceAll("Job", "").replace(/\s+/g, " ").trim();

const WEEK = 7 * 24 * 60 * 60 * 1000;
/** Old tests and retired models stay in the API; the pages list those that ran in the last week. */
const ranLately = (job: ApiJob) => Date.parse(job.predictedRunTime ?? job.currentRunTime ?? "") >= Date.now() - WEEK;

async function jobsOfType(type: string): Promise<ApiJob[]> {
  try {
    return (await api<{ data: ApiJob[] }>(`v2/jobs/type/${type}`)).data ?? [];
  } catch {
    return [];
  }
}

export interface Catalog {
  delay: ApiJob[];
  perf: ApiJob[];
  ai: ApiJob[];
}

/** Every job the site has a page worth reading for. */
export async function catalog(kinds: JobKind[] = ["delay", "perf", "ai"]): Promise<Catalog> {
  const byName = (a: ApiJob, b: ApiJob) => a.internalJobName.localeCompare(b.internalJobName);
  const [delay, google, perf, ai] = await Promise.all([
    kinds.includes("delay") ? jobsOfType(DELAY_TYPE) : [],
    kinds.includes("delay") && isMain ? jobsOfType("GoogleDelay") : [],
    kinds.includes("perf") && HAS_PERF ? jobsOfType("Perf") : [],
    kinds.includes("ai") && isMain ? jobsOfType("AI") : [],
  ]);
  return {
    delay: [...delay, ...google].filter((job) => !HIDDEN_JOBS.has(job.internalJobName) && ranLately(job)).sort(byName),
    perf: perf.filter((job) => ownPerfTest(job.internalJobName) && ranLately(job)).sort(byName),
    ai: ai.filter(ranLately).sort(byName),
  };
}

export async function locations(): Promise<ApiLocation[]> {
  try {
    return ((await api<{ data: ApiLocation[] }>("v2/locations")).data ?? []).filter((location) => location.enabled !== false);
  } catch {
    return [];
  }
}

export interface Overall {
  uniqueLocations?: number;
  normalJobPerLocationRunsLast24H?: number;
  perfJobPerLocationRunsLast24H?: number;
}
export async function overall(): Promise<Overall | null> {
  try {
    return (await api<{ data: Overall }>("v2/jobs/OverallAnalytics")).data ?? null;
  } catch {
    return null;
  }
}

/** What a job's latest finished run says, in words: "1.87 s" or "failed". */
export function latest(job: ApiJob): { ms: number | null; status: string } {
  const done = job.currentRunStatus === "Deployed" || job.currentRunStatus === "Success";
  const status = (done ? job.currentRunStatus : job.lastRunStatus) ?? "unknown";
  const ms = (done ? job.currentRunLengthMs : job.lastRunLengthMs) ?? null;
  return { ms: status === "Deployed" || status === "Success" ? ms : null, status };
}
