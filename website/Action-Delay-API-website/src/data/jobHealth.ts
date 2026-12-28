// Maps a job's current state to a health level used to color its headline value.
// Kept deliberately small and signal-driven so the SignalR scripts can mirror it
// (see the matching logic in src/scripts/signalr-*.js).

export type Health = "good" | "elevated" | "bad";

/** Changes that normally take minutes. A run of theirs still in progress says nothing until it passes this. */
const SLOW_CHANGES: Record<string, number> = { googlelb: 5 * 60_000, googlearmor: 5 * 60_000, azurepurge: 15 * 60_000, azurefirewall: 15 * 60_000, fastlyconfig: 3 * 60_000, fastlydictionary: 3 * 60_000 };

/** How long a run may be in progress before it's shown: `usual`, or longer for a change that takes minutes. */
export const inProgressAfterMs = (job: string | undefined, usual: number) => Math.max(SLOW_CHANGES[job ?? ""] ?? 0, usual);

interface RunTimes {
  internalJobName: string;
  currentRunStatus?: string;
  currentRunLengthMs?: number;
  lastRunTime: Date;
  lastRunLengthMs: number;
  lastRunStatus: string;
  predictedRunTime: Date;
  predictedDelayLengthMs: number;
  predictedRunStatus: string;
}

/** The run to show for a job. The API's prediction is the elapsed time of a run in progress, so a slow change shows its last finished run. */
export const shownRun = (job: RunTimes) =>
  job.internalJobName in SLOW_CHANGES && job.currentRunStatus === "Undeployed" && (job.currentRunLengthMs ?? 0) <= inProgressAfterMs(job.internalJobName, 0)
    ? { time: job.lastRunTime, length: job.lastRunLengthMs, runStatus: job.lastRunStatus }
    : { time: job.predictedRunTime, length: job.predictedDelayLengthMs, runStatus: job.predictedRunStatus };

interface JobHealthInput {
  internalJobName?: string;
  currentRunStatus?: string;
  lastRunStatus?: string;
  currentRunLengthMs?: number;
  predictedRunStatus?: string;
  type?: string;
}

/** Resolve a job (+ optional active-incident flag) to a health level. */
export function jobHealth(job: JobHealthInput, hasIncident = false): Health {
  // Hard error: API failing now, the run errored (too few locations succeeded), or predicted to error.
  if (
    (job.currentRunStatus === "API_Error" && job.lastRunStatus === "API_Error") ||
    job.currentRunStatus === "Errored" ||
    job.predictedRunStatus === "API_Error"
  ) {
    return "bad";
  }

  // Elevated: an active incident, a delayed job, or an in-progress run already
  // running notably long.
  if (
    hasIncident ||
    job.type === "delayed" ||
    job.predictedRunStatus === "Delayed" ||
    (job.currentRunStatus === "Undeployed" && (job.currentRunLengthMs ?? 0) > inProgressAfterMs(job.internalJobName, 30000))
  ) {
    return "elevated";
  }

  return "good";
}

/** The CSS utility class (`.value-good|elevated|bad`) for a job's headline value. */
export function healthValueClass(job: JobHealthInput, hasIncident = false): string {
  return "value-" + jobHealth(job, hasIncident);
}

/** Tailwind background class for a small status dot, by health level. */
export function dotClass(health: Health): string {
  return health === "good"
    ? "bg-green-500"
    : health === "elevated"
    ? "bg-amber-500"
    : "bg-red-500";
}
