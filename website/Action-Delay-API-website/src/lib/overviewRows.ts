// A job reduced to what a listing-page table row needs. Built server-side from
// the REST job list and rebuilt in the browser when SignalR pushes an update,
// so both sides agree on "current" and health.

import { inProgressAfterMs, jobHealth, type Health } from "../data/jobHealth";

export interface RowJob {
  internalJobName: string;
  jobName: string;
  jobDescription?: string;
  currentRunStatus?: string;
  currentRunLengthMs?: number;
  lastRunStatus?: string;
  lastRunLengthMs?: number;
  predictedRunStatus?: string;
  type?: string;
}

export interface OverviewRow {
  id: string;
  name: string;
  /** How the job is measured; shown as the name's tooltip. */
  description: string | null;
  group: string;
  href: string;
  health: Health;
  incident: boolean;
  /** Counted in fleet-wide stats and highlights (see PROPAGATION_DELAY_JOBS). */
  pooled: boolean;
  /** Latest completed value, or the elapsed time of a run still in flight. */
  currentMs: number | null;
  state: "done" | "running" | "error";
}

export function toRow(job: RowJob, group: string, hrefBase: string, hasIncident = false, pooled = true): OverviewRow {
  const done = job.currentRunStatus === "Deployed" || job.currentRunStatus === "Success";
  // "Errored": the run finished but too few locations succeeded, so its length isn't a real delay.
  const error = job.currentRunStatus === "Failure" || job.currentRunStatus === "Errored" || (job.currentRunStatus === "API_Error" && job.lastRunStatus === "API_Error");
  // A new run starts every minute, so only call it "running" once it has been
  // in flight long enough to matter (the cards use the same 5s floor).
  const running = (job.currentRunStatus === "Undeployed" || job.currentRunStatus === "Pending") && (job.currentRunLengthMs ?? 0) > inProgressAfterMs(job.internalJobName, 5000);
  return {
    id: job.internalJobName,
    name: job.jobName.replaceAll("Job", "").trimEnd(),
    description: job.jobDescription || null,
    group,
    href: `${hrefBase}/${job.internalJobName}`,
    health: jobHealth(job, hasIncident),
    incident: hasIncident,
    pooled,
    currentMs: error ? null : ((done || running ? job.currentRunLengthMs : job.lastRunLengthMs) ?? null),
    state: error ? "error" : running ? "running" : "done",
  };
}
