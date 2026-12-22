// GET /api/run?job=worker[&at=2026-12-21T14:31:00Z] -> one run, location by location (see lib/run.ts).

import type { APIRoute } from "astro";
import { PROPAGATION_DELAY_JOBS } from "../../data/jobCategories";
import { json } from "../../lib/compare/runtime";
import { cached } from "../../lib/history";
import { loadRun } from "../../lib/run";

export const prerender = false;

const MINUTE = 60_000;
const MAX_AGE = 390 * 24 * 60 * MINUTE;

export const GET: APIRoute = async ({ url }) => {
  const job = url.searchParams.get("job") ?? "";
  if (!PROPAGATION_DELAY_JOBS.has(job)) return json({ error: "unknown job" }, 404);
  const asked = url.searchParams.get("at");
  const at = asked === null ? null : Math.floor(Date.parse(asked) / MINUTE) * MINUTE;
  if (at !== null && !(at > Date.now() - MAX_AGE && at < Date.now())) return json({ error: "at must be a time in the last 390 days" }, 400);

  // A past run never changes, but its list of the day's slowest runs does.
  const run = await cached(`run/${job}/${at ?? "latest"}`, () => loadRun(job, at), at === null ? 30 : 600);
  if (!run) return json({ error: "no run found" }, 404);
  const response = json(run);
  response.headers.set("cache-control", "public, max-age=30");
  return response;
};
