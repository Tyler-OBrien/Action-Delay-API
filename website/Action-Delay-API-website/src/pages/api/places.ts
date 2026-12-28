// GET /api/places?kind=job|perf|ai&job=<name>&from=<ms>&to=<ms> -> each location's usual time and success (see lib/places.ts).

import type { APIRoute } from "astro";
import { LIMITS } from "../../lib/compare/catalog";
import { json } from "../../lib/compare/runtime";
import type { JobKind } from "../../lib/places";
import { placeTimes } from "../../lib/placesServer";
import { msParam } from "../../lib/servedFromServer";

export const prerender = false;

const KINDS = ["job", "perf", "ai"];
const JOB_PATTERN = /^[@A-Za-z0-9._\/-]{1,160}$/;
const MAX_SPAN = LIMITS.maxSpanDays * 24 * 60 * 60 * 1000;

export const GET: APIRoute = async ({ url }) => {
  const kind = url.searchParams.get("kind") ?? "", job = url.searchParams.get("job") ?? "";
  const from = msParam(url.searchParams.get("from")), to = msParam(url.searchParams.get("to"));
  if (!KINDS.includes(kind) || !JOB_PATTERN.test(job)) return json({ error: "bad kind or job" }, 400);
  if (from === null || to === null || !(to > from) || to - from > MAX_SPAN) return json({ error: "bad from or to" }, 400);
  const places = await placeTimes(kind as JobKind, job, from, Math.min(to, Date.now()));
  if (!places) return json({ error: "nothing found" }, 404);
  const response = json({ places });
  response.headers.set("cache-control", "public, max-age=60");
  return response;
};
