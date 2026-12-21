import type { APIRoute } from "astro";
import { catalog, overall } from "../lib/agent/data";
import { llmsTxt } from "../lib/agent/docs";

export const GET: APIRoute = async () => {
  const [jobs, totals] = await Promise.all([catalog(), overall()]);
  return new Response(llmsTxt({ jobs, overall: totals }), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300", "access-control-allow-origin": "*" } });
};
