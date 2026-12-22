import type { Job } from "../../models/cloudflare/job";

const WEEK = 7 * 24 * 60 * 60 * 1000;

/** A job that hasn't been due for a week isn't run any more. */
export const isStopped = (job: Job) => new Date(job.predictedRunTime).getTime() < Date.now() - WEEK;
