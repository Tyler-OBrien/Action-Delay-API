// One page for every delay job, performance test and Workers AI model that ran in the last week, read from the API.

import type { APIRoute } from "astro";
import { catalog, jobUrl } from "../lib/agent/data";
import { urlset, XML_HEADERS } from "../lib/sitemap";

export const GET: APIRoute = async () => {
  const jobs = await catalog();
  const all = [...jobs.delay, ...jobs.perf, ...jobs.ai];
  // An empty file would tell a crawler the pages are gone, when it is the API that didn't answer
  if (!all.length) return new Response("The job list is unavailable right now.\n", { status: 503, headers: { "retry-after": "300", "content-type": "text/plain; charset=utf-8" } });
  return new Response(urlset(all.map((job) => ({ loc: jobUrl(job) }))), { headers: XML_HEADERS });
};
