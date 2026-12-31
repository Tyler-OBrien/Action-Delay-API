// A small Model Context Protocol server over Streamable HTTP, at /mcp. It is stateless: every POST is one JSON-RPC
// message answered with JSON, there are no sessions and no stream. The tools read the same public API the site does.

import { readJson } from "../compare/runtime";
import { DELAY_TYPE, forSite, HAS_PERF, isMain, PROVIDER, SITE_KEY } from "../provider";
import { SITE_NAME, SITE_URL } from "../site";
import { api, catalog, displayName, jobSegment, jobUrl, kindOf, locations, type ApiJob, type JobKind } from "./data";

export const MCP_VERSION = "1.0.0";
const PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const MAX_BATCH = 5; // the older protocols allow a list of messages in one request
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type, accept, mcp-protocol-version, mcp-session-id",
};

const RANGES: Record<string, number> = { "6h": 6, "24h": 24, "3d": 72, "7d": 168, "30d": 720, "90d": 2160, "1y": 8760 };
const REGIONS = ["NA", "EU", "AS", "SA", "OC", "AF", "ME"];
const KINDS: JobKind[] = isMain ? ["delay", "perf", "ai"] : HAS_PERF ? ["delay", "perf"] : ["delay"];
const STATS = ["Median", "Avg", "Min", "Max"];

const object = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });

const TOOLS = [
  {
    name: "get_status",
    title: `Current ${PROVIDER} delays`,
    description: `The latest propagation delay and state of every delay job: ${forSite({ cloudflare: "DNS updates, Worker deploys, WAF and page rules, cache purge, certificates, custom hostnames and the analytics pipelines", bunny: "DNS updates, edge scripts, edge rules, Shield WAF rules, cache purge, storage replication and log forwarding", google: "Cloud DNS records, load balancer URL maps, Cloud Armor rules and Cloud CDN purges", aws: "Route 53 records, CloudFront functions, CloudFront purges and AWS WAF rules", azure: "DNS records, Front Door cache purges and Front Door firewall rules", vercel: "DNS records, cache purges by tag and firewall rules", fastly: "service config updates, dictionary updates, cache purges and log delivery" })}. Durations are milliseconds.`,
    inputSchema: object({}),
  },
  {
    name: "list_jobs",
    title: "List jobs",
    description: `The jobs of one kind with their latest run: delay (propagation of configuration changes)${isMain ? ", perf (response time of cloud platforms and storage services) or ai (Workers AI models)" : HAS_PERF ? ` or perf (response time of ${PROVIDER} services)` : ""}. Only jobs that ran in the last week.`,
    inputSchema: object({
      kind: { type: "string", enum: KINDS, default: "delay" },
      query: { type: "string", description: "Words that must all be in the job's name or description." },
    }),
  },
  {
    name: "get_job",
    title: "Get a job",
    description: "One job by name: what it measures, its last and current run, the last day's success rate, and for delay jobs the medians over 1, 30 and 90 days and the latest run at each probe location.",
    inputSchema: object({ name: { type: "string", description: `The job's internalJobName, as returned by get_status or list_jobs, such as ${forSite({ cloudflare: "dns, worker or @cf/meta/llama-3.3-70b-instruct-fp8-fast", bunny: "bunnydns or bunny-scripts-uncached-10kb", google: "googledns or googlecloud-run-uncached-hello-world", aws: "awsdns or aws-lambda-uncached-hello-world", azure: "azuredns or azure-frontdoor-cached-static", vercel: "verceldns or vercelpurge", fastly: "fastlyconfig or fastly-compute-uncached-10kb" })}.` } }, ["name"]),
  },
  {
    name: "get_history",
    title: "History of a job",
    description: `A job's measurement over time, about 48 points across the range, in milliseconds. For delay jobs this is the propagation delay (run length)${HAS_PERF ? `; for ${isMain ? "perf and ai" : "perf"} jobs the response time` : ""}. Delay jobs can be narrowed to one region or one probe location.`,
    inputSchema: object({
      name: { type: "string", description: "The job's internalJobName." },
      range: { type: "string", enum: Object.keys(RANGES), default: "24h" },
      statistic: { type: "string", enum: STATS, default: "Median" },
      region: { type: "string", enum: REGIONS, description: "Delay jobs only." },
      location: { type: "string", description: "Delay jobs only: a probe location's name from list_locations, such as FRA." },
    }, ["name"]),
  },
  {
    name: "list_locations",
    title: "Probe locations",
    description: "The probe locations measurements are made from: airport code, city, region, hosting provider and the Cloudflare data center each one reaches.",
    inputSchema: object({ region: { type: "string", enum: REGIONS } }),
  },
].map((tool) => ({ ...tool, annotations: { readOnlyHint: true, openWorldHint: true } }));

type Arguments = Record<string, unknown>;

const summary = (job: ApiJob) => ({
  name: job.internalJobName,
  title: displayName(job),
  kind: kindOf(job),
  description: job.jobDescription,
  currentRunStatus: job.currentRunStatus,
  currentRunLengthMs: job.currentRunLengthMs,
  currentRunTime: job.currentRunTime,
  lastRunStatus: job.lastRunStatus,
  lastRunLengthMs: job.lastRunLengthMs,
  lastRunTime: job.lastRunTime,
  url: jobUrl(job),
});

async function findJob(value: unknown): Promise<ApiJob> {
  const name = String(value ?? "").trim();
  if (!name || name.length > 200) throw new Error("name must be a job's internalJobName.");
  return (await api<{ data: ApiJob }>(`v2/jobs/${jobSegment(name)}`)).data;
}

async function call(name: string, args: Arguments): Promise<unknown> {
  switch (name) {
    case "get_status": {
      const [{ delay }, incidents] = await Promise.all([catalog(["delay"]), api<{ data: any[] }>(`v2/incidents/type/${DELAY_TYPE}`).catch(() => ({ data: [] }))]);
      if (!delay.length) throw new Error("The jobs couldn't be loaded.");
      const active = (incidents.data ?? []).filter((incident) => incident.active);
      return { jobs: delay.map(summary), activeIncidents: active, url: `${SITE_URL}/` };
    }
    case "list_jobs": {
      const kind = KINDS.find((known) => known === args.kind) ?? "delay";
      const words = String(args.query ?? "").toLowerCase().split(/\s+/).filter(Boolean).slice(0, 10);
      const jobs = (await catalog([kind]))[kind].filter((job) => {
        const text = `${job.jobName} ${job.internalJobName} ${job.jobDescription ?? ""}`.toLowerCase();
        return words.every((word) => text.includes(word));
      });
      return { kind, matching: jobs.length, jobs: jobs.map(summary) };
    }
    case "get_job": {
      const job = await findJob(args.name);
      const segment = jobSegment(job.internalJobName);
      const now = Date.now();
      const day = `StartDateTime=${new Date(now - 86_400_000).toISOString()}&EndDateTime=${new Date(now).toISOString()}`;
      const [quick, rate, places] = await Promise.all([
        api<{ period: string; median_run_length: string }[]>(`v1/quick/QuickAnalytics/${segment}`).catch(() => []),
        api<{ data: any }>(`v2/jobs/${segment}/successrate?${day}`).catch(() => null),
        kindOf(job) === "delay" ? api<{ data: any[] }>(`v2/jobs/${segment}/locations`).catch(() => ({ data: [] })) : { data: [] },
      ]);
      const median = (period: string) => {
        const value = Number(quick.find((row) => row.period === period)?.median_run_length);
        return Number.isFinite(value) ? value : null;
      };
      const slowest = quick.find((row) => /^\d{4}-/.test(row.period));
      return {
        ...summary(job),
        // Perf and AI jobs have no medians here; get_history has theirs
        ...(kindOf(job) === "delay" ? { medianRunLengthMs: { last1Day: median("Last 1 Day"), last30Days: median("Last 30 Days"), last90Days: median("Last 90 Days") } } : {}),
        ...(slowest && Number.isFinite(Number(slowest.median_run_length)) ? { slowestRunLastDay: { started: `${slowest.period.replace(" ", "T")}Z`, lengthMs: Number(slowest.median_run_length) } } : {}),
        ...(rate?.data ? { last24Hours: { runs: rate.data.totalCount, succeeded: rate.data.successCount, successRatePercent: rate.data.successRate } } : {}),
        ...(places.data?.length
          ? { locations: places.data.map((row) => ({ location: row.locationName, currentRunStatus: row.currentRunStatus, currentRunLengthMs: row.currentRunLengthMs, lastRunStatus: row.lastRunStatus, lastRunLengthMs: row.lastRunLengthMs })) }
          : {}),
      };
    }
    case "get_history": {
      const job = await findJob(args.name);
      const kind = kindOf(job);
      const range = Object.hasOwn(RANGES, String(args.range)) ? String(args.range) : "24h";
      const statistic = STATS.includes(String(args.statistic)) ? String(args.statistic) : "Median";
      const region = args.region === undefined ? null : String(args.region).toUpperCase();
      const place = args.location === undefined ? null : String(args.location).trim();
      if (region && !REGIONS.includes(region)) throw new Error(`region must be one of ${REGIONS.join(", ")}.`);
      if (place && !/^[\w-]{1,40}$/.test(place)) throw new Error("location must be a probe location's name, such as FRA.");
      if ((region || place) && kind !== "delay") throw new Error("region and location apply to delay jobs only.");
      const metric = `${statistic}${kind === "delay" ? "RunLength" : "ApiResponseLatency"}`;
      const end = Date.now();
      const segment = jobSegment(job.internalJobName);
      const scope = place ? `/locations/${encodeURIComponent(place)}` : region ? `/locations/region/${region}` : "";
      const query = `StartDateTime=${new Date(end - RANGES[range] * 3_600_000).toISOString()}&EndDateTime=${new Date(end).toISOString()}&Metrics=${metric}&MaxPoints=48`;
      const { data } = await api<{ data: { points: Record<string, any>[]; groupByMinutesInterval: number } }>(`v2/jobs/${segment}${scope}/analytics?${query}`);
      const key = metric[0].toLowerCase() + metric.slice(1);
      return {
        name: job.internalJobName, measure: kind === "delay" ? "propagation delay" : "response time", statistic, unit: "ms", range,
        ...(place ? { location: place } : region ? { region } : {}),
        intervalMinutes: data.groupByMinutesInterval,
        // The API adds a point for a run still in flight, whose value is only the time elapsed so far
        points: (data.points ?? []).filter((point) => !point.undeployed).map((point) => ({ time: point.timePeriod, value: point[key] ?? null })),
        url: jobUrl(job),
      };
    }
    case "list_locations": {
      const region = args.region === undefined ? null : String(args.region).toUpperCase();
      const all = await locations();
      if (!all.length) throw new Error("The locations couldn't be loaded.");
      const rows = all.filter((place) => !region || place.friendlyRegionName === region);
      return {
        count: rows.length,
        locations: rows.map((place: any) => ({ name: place.locationName, place: place.friendlyLocationName, region: place.friendlyRegionName, provider: place.provider, asn: place.asn, cloudflareDataCenter: place.iata, msToCloudflare: place.cfLatency })),
        url: `${SITE_URL}/locations/`,
      };
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

interface Message {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, any>;
}

async function answer(message: Message): Promise<object | null> {
  const reply = (result: unknown) => ({ jsonrpc: "2.0", id: message.id ?? null, result });
  const fail = (code: number, text: string) => ({ jsonrpc: "2.0", id: message.id ?? null, error: { code, message: text } });
  if (!message || message.jsonrpc !== "2.0" || typeof message.method !== "string") return fail(-32600, "Invalid request");
  // A notification has no id and gets no answer
  if (message.id === undefined || message.id === null) return null;
  switch (message.method) {
    case "initialize": {
      const asked = String(message.params?.protocolVersion ?? "");
      return reply({
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: isMain ? "action-delay-api" : `action-delay-api-${SITE_KEY}`, title: SITE_NAME, version: MCP_VERSION },
        instructions: `${isMain ? "How long Cloudflare configuration changes take to reach the edge, plus response times of cloud platforms and Workers AI models. Start with get_status; list_jobs finds performance tests and models" : `How long ${PROVIDER} configuration changes take to go live${HAS_PERF ? `, plus response times of ${PROVIDER} services` : ""}. Start with get_status; list_jobs finds ${HAS_PERF ? "performance tests" : "jobs by name"}`}; get_job and get_history read one job. All durations are milliseconds. All data is public and read-only.`,
      });
    }
    case "ping":
      return reply({});
    case "tools/list":
      return reply({ tools: TOOLS });
    case "tools/call": {
      const name = String(message.params?.name ?? "");
      if (!TOOLS.some((tool) => tool.name === name)) return fail(-32602, `Unknown tool: ${name}`);
      try {
        const result = await call(name, (message.params?.arguments ?? {}) as Arguments);
        return reply({ content: [{ type: "text", text: JSON.stringify(result) }], structuredContent: result, isError: false });
      } catch (error) {
        return reply({ content: [{ type: "text", text: error instanceof Error ? error.message : "The tool failed." }], isError: true });
      }
    }
    case "resources/list":
      return reply({ resources: [] });
    case "prompts/list":
      return reply({ prompts: [] });
    default:
      return fail(-32601, `Method not found: ${message.method}`);
  }
}

export async function mcpResponse(request: Request): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "POST") {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "This server answers POST only; it keeps no stream open." } }, { status: 405, headers: { ...CORS, allow: "POST, OPTIONS" } });
  }
  let body: unknown;
  try {
    body = await readJson(request);
  } catch (error) {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: `Parse error: ${error instanceof Error ? error.message : "unreadable"}` } }, { status: 400, headers: CORS });
  }
  const headers = { ...CORS, "cache-control": "no-store" };
  if (Array.isArray(body)) {
    if (body.length > MAX_BATCH) {
      return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: `Send at most ${MAX_BATCH} messages at once.` } }, { status: 400, headers });
    }
    const answers = (await Promise.all(body.map((message) => answer(message as Message)))).filter(Boolean);
    return answers.length ? Response.json(answers, { headers }) : new Response(null, { status: 202, headers });
  }
  const result = await answer(body as Message);
  return result ? Response.json(result, { headers }) : new Response(null, { status: 202, headers });
}
