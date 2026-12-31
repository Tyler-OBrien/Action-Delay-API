// GET /api/digest -> a short AI-written summary of the whole site, one line per area: Cloudflare
// propagation delay and routing first, then Workers AI and Cloudflare performance. Each area's
// category (Healthy / Mostly healthy / Potential issues) is decided in lib/siteDigest.ts; the
// model only words the lines, from those facts, which are returned beside it. Behind the
// unlinked /digest page.
//
// It takes no input, so it's edge-cached (5 minutes): the model runs at most once per window
// however often the page is loaded. An answer without a summary is kept for one minute only.

import type { APIRoute } from "astro";
import { buildOverview, type OverviewPayload } from "../../lib/compare/overview";
import { ai, aiContent, graphqlEndpoint, json } from "../../lib/compare/runtime";
import { routingDigest, unverifiedNumbers, type LivePayload } from "../../lib/routingDigest";
import { edgeCache } from "../../lib/servedFromServer";
import { digestLines, siteDigest, type DelayInput, type DigestIncident, type DigestJob } from "../../lib/siteDigest";
import { GET as overviewRoute } from "./overview/[kind]";
import { GET as liveRoute } from "./routing-live";

export const prerender = false;

// A reasoning model, run with reasoning off: at its default effort it spent 5,000 tokens and 27 s
// thinking about this input and often returned nothing; without, it answers in about 3 s and
// quoted the figures just as accurately.
const MODEL = "@cf/deepseek-ai/deepseek-v4.1-flash-1214";
const CACHE_MS = 5 * 60 * 1000;
const API_BASE = "https://delay.cloudflare.chaika.me";
const DAY = 24 * 60 * 60 * 1000;

const SYSTEM = `You write a very short status briefing for an engineer about a site that monitors Cloudflare.

The input is JSON. Each part has a "status" that is already decided: "Healthy", "Mostly healthy"
or "Potential issues". Never judge the status yourself and never contradict it.
- "cloudflareDelay": how long configuration changes take to propagate. "standouts" are the jobs
  that differ from usual; every other job is normal.
- "routing": where requests are served, per Cloudflare plan. "Abroad" means served from a
  different continent than the probe. "unusual" locations are abroad clearly more than their own
  usual level; "abroadAsUsual" ones are routine and not worth mentioning.
- "secondary": minor areas. "bunnyDelay" and "googleDelay" are the same measurement as
  "cloudflareDelay" for other providers; "workersAi" and "cloudflarePerformance" list what is
  slower than usual or has errors.

Write plain text, no markdown: one line per part, each starting with its label and a colon,
in this order, with nothing else:
Overall: one sentence of at most 18 words naming the one or two most notable things.
Cloudflare delay: one sentence of at most 30 words.
Routing: one sentence of at most 30 words.
Bunny delay: one sentence of at most 20 words.
Google Cloud delay: one sentence of at most 20 words.
Workers AI: one sentence of at most 20 words.
Cloudflare performance: one sentence of at most 20 words.

Rules:
- Leave out the line of any part whose status is "Healthy", except "Overall", which is always
  written. Leave out the line of any part missing from the input.
- Name at most the two most important items in a line, each with one or two figures. If there
  are more, give the total count from the input instead of listing them. For routing, mention
  only locations in an "unusual" list or failing probes, with how far above usual they are.
- Use ONLY names and figures that appear in the input, written exactly as given (for example
  "2.4 s", "35%"). Never convert units, add up, average or otherwise derive a figure.
- Shorten names sensibly: "Tel Aviv (TLV)" rather than the full place name, a model's name
  without its "@cf/vendor/" prefix.
- Each status is shown beside its line, so do not write the words "healthy" or "issues". In
  "Overall", lead with Cloudflare delay and routing; if every status is "Healthy", say that
  nothing stands out.
- Do not explain causes or speculate; the data does not say why.
`;

/** Runs one of this site's own routes in-process (they only read the request, its URL and params). */
async function own<T>(route: APIRoute, path: string, request: Request, params: Record<string, string> = {}): Promise<T | null> {
  try {
    const url = new URL(path, request.url);
    const resp = await (route as any)({ request: new Request(url), url, params });
    return resp.ok ? await resp.json() : null;
  } catch {
    return null;
  }
}

async function rest<T>(path: string): Promise<T[] | null> {
  try {
    const resp = await fetch(`${API_BASE}${path}`, { signal: AbortSignal.timeout(8000) });
    return resp.ok ? (((await resp.json()).data ?? []) as T[]) : null;
  } catch {
    return null;
  }
}

/** Cloudflare's perf jobs that ran in the last day, through the same queries as the listing overviews. */
async function perfOverview(now: number): Promise<OverviewPayload | null> {
  try {
    const jobs = (await rest<DigestJob>("/v2/jobs/type/Perf") ?? [])
      .filter((j) => j.internalJobName.startsWith("cloudflare-") && Date.parse(j.currentRunTime ?? j.lastRunTime ?? "") >= now - DAY)
      .map((j) => j.internalJobName);
    if (!jobs.length) return null;
    return await buildOverview("perf", { jobs, skipHourly: true }, graphqlEndpoint(), fetch, now);
  } catch (err) {
    console.error("digest: perf overview failed", err instanceof Error ? err.message : String(err));
    return null;
  }
}

/** Another provider's delay jobs, through the same queries as Cloudflare's. Its fleet numbers aren't used. */
async function otherDelay(type: string, now: number): Promise<DelayInput | null> {
  try {
    const [jobs, incidents] = await Promise.all([rest<DigestJob>(`/v2/jobs/type/${type}`), rest<DigestIncident>(`/v2/incidents/type/${type}`)]);
    if (!jobs?.length) return null;
    const overview = await buildOverview("delay", { jobs: jobs.map((j) => j.internalJobName), skipHourly: true }, graphqlEndpoint(), fetch, now);
    return { overview, jobs, incidents };
  } catch (err) {
    console.error(`digest: ${type} overview failed`, err instanceof Error ? err.message : String(err));
    return null;
  }
}

export const GET: APIRoute = async ({ request }) => {
  const now = Date.now();
  const cache = edgeCache();
  const cacheKey = new Request(new URL(`/api/digest?t=${Math.floor(now / CACHE_MS)}`, request.url).toString());
  const hit = await cache?.match(cacheKey).catch(() => undefined);
  if (hit) return hit;

  const [live, delay, aiOverview, perf, delayJobs, incidents, bunny, google] = await Promise.all([
    own<LivePayload>(liveRoute, "/api/routing-live", request),
    own<OverviewPayload>(overviewRoute, "/api/overview/delay", request, { kind: "delay" }),
    own<OverviewPayload>(overviewRoute, "/api/overview/ai", request, { kind: "ai" }),
    perfOverview(now),
    rest<DigestJob>("/v2/jobs/type/CloudflareDelay"),
    rest<DigestIncident>("/v2/incidents/type/CloudflareDelay"),
    otherDelay("BunnyDelay", now),
    otherDelay("GoogleDelay", now),
  ]);
  // The two things the page is about; without either there is nothing worth summarising.
  if (!live?.newest && !delay) return json({ error: "delay and routing data are both unavailable" }, 502);

  const facts = siteDigest({
    // Right now only: the summary doesn't describe the last 24 hours, so that query isn't run.
    routing: live?.newest ? routingDigest(live, null, now) : null,
    delay: { overview: delay, jobs: delayJobs ?? [], incidents },
    bunny,
    google,
    ai: aiOverview,
    perf,
  }, now);

  let text: string | null = null;
  let error: string | null = null;
  try {
    const response = await ai().run(MODEL, {
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: JSON.stringify(facts) },
      ],
      max_completion_tokens: 600,
      temperature: 0.2,
      reasoning_effort: "none",
    });
    const content = aiContent(response);
    text = typeof content === "string" && content.trim() ? content.trim() : null;
    if (!text) error = "no summary was produced";
  } catch (err) {
    error = "the model didn't answer";
    console.error(`digest: ${MODEL} call failed`, err instanceof Error ? err.message : String(err));
  }

  const resp = json({
    text,
    lines: text ? digestLines(text) : {},
    error,
    model: MODEL,
    generatedAt: new Date(now).toISOString(),
    unverifiedNumbers: text ? unverifiedNumbers(text, facts) : [],
    facts,
  });
  resp.headers.set("cache-control", `public, max-age=60, s-maxage=${text ? 300 : 60}`);
  if (cache) await cache.put(cacheKey, resp.clone()).catch(() => undefined);
  return resp;
};
