// The texts written for programs that read the site: llms.txt, the skill that teaches an agent the API, and the
// catalogs that point at both. Kept in one place so they can't drift apart. Every endpoint named here was checked
// against the live API; keep it that way when the API changes.

import { formatDuration } from "../duration";
import { SITES } from "../../data/sites";
import { forSite, HAS_PERF, isMain, PROVIDER, SITE_KEY, STEADY_JOB } from "../provider";
import { API_DOCS_URL, API_URL, MCP_URL, OPENAPI_URL, SITE_NAME, SITE_SUMMARY, SITE_URL, SOURCE_URL } from "../site";
import { displayName, jobUrl, latest, type ApiJob, type Catalog, type Overall } from "./data";

export const SKILL_NAME = isMain ? "action-delay-api" : `action-delay-api-${SITE_KEY}`;
export const SKILL_DESCRIPTION = !isMain
  ? `Look up how long ${PROVIDER} configuration changes (${forSite({ cloudflare: "", bunny: "DNS, edge scripts, edge rules, Shield WAF rules, cache purge, storage replication", google: "Cloud DNS, load balancer URL maps, Cloud Armor rules, Cloud CDN purges", aws: "Route 53, CloudFront functions, CloudFront purges, AWS WAF rules", azure: "DNS, Front Door purges, Front Door firewall rules", vercel: "DNS, cache purges by tag, firewall rules", fastly: "service config updates, dictionary updates, cache purges, log delivery" })}) ` +
    `currently take to go live, and their history${HAS_PERF ? `, plus response times of ${PROVIDER} services` : ""}, through the ` +
    "Action-Delay-API JSON API, search endpoint or MCP server."
  : "Look up how long Cloudflare configuration changes (DNS, Workers, WAF rules, cache purge and more) currently take " +
  "to reach the edge, and their history, plus response times of cloud platforms and Workers AI models, through " +
  "the Action-Delay-API JSON API, search endpoint or MCP server.";

const API_GUIDE = `## The API

Base URL: ${API_URL}. Read-only, JSON, no key or sign-in, and ${SITE_KEY === "bunny" ? "browsers may call it only from this site; from anywhere else call it from a server or use the MCP server" : "any origin may call it from a browser"}. Answers are \`{ "data": ... }\` or \`{ "error": { "code", "message", "type" } }\`. All durations are milliseconds and all times are UTC. The OpenAPI description is at ${OPENAPI_URL} and browsable at ${API_DOCS_URL}.

Jobs. A job is one thing measured again and again, ${forSite({ cloudflare: "about once a minute", bunny: "about once a minute", google: "every 1 to 20 minutes", aws: "every 1 to 30 minutes", azure: "every 5 to 20 minutes", vercel: "every 5 to 30 minutes", fastly: "every 1 to 30 minutes" })}. Its \`internalJobName\` is the name used in every path.

- \`GET /v2/jobs/type/{type}\`: the jobs of one type. \`CloudflareDelay\` (propagation delay of Cloudflare changes), \`BunnyDelay\`, \`GoogleDelay\`, \`AWSDelay\`, \`AzureDelay\`, \`VercelDelay\` and \`FastlyDelay\` (the same for Bunny, Google Cloud, AWS, Azure, Vercel and Fastly), \`VultrDelay\` (a Vultr DNS update), \`GoDaddyDelay\` (a GoDaddy DNS update), \`Perf\` (response time of platforms and storage) or \`AI\` (Workers AI models). Each job has \`jobName\`, \`internalJobName\`, \`jobType\`, \`jobDescription\`, and for the last and the current run \`lastRunTime\`, \`lastRunLengthMs\`, \`lastRunStatus\`, \`currentRunTime\`, \`currentRunLengthMs\`, \`currentRunStatus\`. The Perf and AI lists include retired tests and models; check \`currentRunTime\`.
- \`GET /v2/jobs/{name}\`: one job. A model name's slashes may be sent as they are or as \`%2F\`. An unknown name answers 404 with type \`job_not_found\`.
- \`GET /v2/jobs/{name}/locations\` and \`/v2/jobs/{name}/locations/{locationName}\`: the same run fields for each probe location, with the Cloudflare data center (\`coloId\`) that answered.
- \`GET /v1/quick/QuickAnalytics/{name}\`: a bare array of \`{ period, median_run_length }\`, the median as a string, for \`Last 1 Day\`, \`Last 30 Days\` and \`Last 90 Days\`. A row whose period is a timestamp is the slowest run of the last day: when it started and how long it took. \`/v1/quick/QuickAnalytics/type/{type}\` gives the last day's median for every job of a type. Perf and AI jobs answer \`NaN\` here; use the analytics below.
- \`GET /v2/incidents/type/{type}\`: incidents for a job type, each naming its job in \`target\` and whether it is still \`active\`. \`GET /v2/jobs/OverallAnalytics\`: how many locations and runs in the last 24 hours.

History. These take \`StartDateTime\` and \`EndDateTime\` (ISO 8601, both required), \`Metrics\` (required, comma-separated) and \`MaxPoints\` (default 100, from 10 to 250). The answer is \`{ points: [{ timePeriod, ...one property per metric in camelCase }], groupByMinutesInterval }\`. Data starts in ${forSite({ cloudflare: "July 2023", bunny: "November 2024 for \`bunnydns\` and later for newer jobs", google: "July 2026 for \`googledns\` and September 2026 for the other delay jobs", aws: "December 2026 for the AWS delay jobs", azure: "December 2026", vercel: "December 2026", fastly: "December 2026 for the delay jobs" })}. A last point marked \`undeployed: true\` is a run still in progress, holding only the time elapsed so far: leave it out. The first and last points may cover only part of their interval.

- \`GET /v2/jobs/{name}/analytics\`: one job. Metrics: \`MinRunLength\`, \`MaxRunLength\`, \`AvgRunLength\`, \`MedianRunLength\` (the delay, for delay jobs) and \`MinApiResponseLatency\`, \`MaxApiResponseLatency\`, \`AvgApiResponseLatency\`, \`MedianApiResponseLatency\`. For Perf and AI jobs the measurement is the ApiResponseLatency set; their RunLength metrics come back empty.
- \`GET /v2/jobs/analytics/type/{type}\`: the same across every job of a type.
- \`GET /v2/jobs/{name}/locations/{locationName}/analytics\` and \`/v2/jobs/{name}/locations/region/{region}/analytics\`: delay jobs only, for one probe location or one region (\`NA\`, \`EU\`, \`AS\`, \`SA\`, \`OC\`, \`AF\`, \`ME\`). Metrics: the RunLength set and \`MinEdgeResponseLatency\`, \`MaxEdgeResponseLatency\`, \`AvgEdgeResponseLatency\`, \`MedianEdgeResponseLatency\` (how long the edge took to answer the probe).
- \`GET /v2/jobs/{name}/successrate\`: \`successCount\`, \`totalCount\` and \`successRate\` (a percentage) overall and per point. No \`Metrics\` needed.
- \`GET /v2/jobs/{name}/erroranalytics\` and \`/v2/jobs/erroranalytics/type/{type}\`: points of \`{ timePeriod, jobName, error, count }\`. \`Metrics\` must still be given (any valid name).
- \`ExcludeInfrastructureFailures=true\` on any of these leaves out runs that failed because of the probes themselves.

Locations.

- \`GET /v2/locations\` and \`/v2/locations/{locationName}\`: the probe locations. \`locationName\` is an airport code such as \`FRA\`; also \`friendlyLocationName\`, \`friendlyRegionName\` (the region codes above), \`provider\`, \`asn\`, \`cfLatency\` (ms to Cloudflare), and the Cloudflare data center it reaches (\`coloId\`, \`iata\`).

Example: the current ${forSite({ cloudflare: "Workers deploy", bunny: "edge script deploy", google: "Cloud Armor rule", aws: "CloudFront purge", azure: "Front Door purge", vercel: "firewall rule", fastly: "config update" })} delay.

\`\`\`
GET ${API_URL}/v2/jobs/${forSite({ cloudflare: "worker", bunny: "bunnyedgescript", google: "googlearmor", aws: "awspurge", azure: "azurepurge", vercel: "vercelfirewall", fastly: "fastlyconfig" })}
\`\`\`

Example: the median DNS update delay in Europe, hourly over one day.

\`\`\`
GET ${API_URL}/v2/jobs/${isMain ? "dns" : STEADY_JOB.job}/locations/region/EU/analytics?StartDateTime=2026-12-20T00:00:00Z&EndDateTime=2026-12-21T00:00:00Z&Metrics=MedianRunLength&MaxPoints=24
\`\`\``;

const SITE_GUIDE = `## The website

Every page is also available as Markdown: send \`Accept: text/markdown\`, or add \`.md\` to the address (\`/job/${STEADY_JOB.job}.md\`, \`/about.md\`, and \`/index.md\` for the home page). Charts are drawn in the browser, so the Markdown carries the current figures and not the series; read history from the API.

- ${SITE_URL}/ : the current delay and state of every ${PROVIDER} delay job.
- ${SITE_URL}/delay/ and ${SITE_URL}/job/{internalJobName}/ : the delay jobs and one job's figures.
${!HAS_PERF ? "" : `- ${SITE_URL}/perf/ and ${SITE_URL}/perf/{internalJobName}/ : performance tests of ${!isMain ? `${PROVIDER} services` : `cloud platforms and storage.
- ${SITE_URL}/ai/ and ${SITE_URL}/ai/{model}/ : Workers AI models, such as ${SITE_URL}/ai/@cf/meta/llama-3.3-70b-instruct-fp8-fast/ .
- ${SITE_URL}/routing/ : how often Cloudflare serves a request from another continent, per plan`}.
`}- ${SITE_URL}/locations/ : the probe locations.
- ${SITE_URL}/about/ : what is measured and how.
${isMain ? "" : `\nThe same measurements for other providers: ${SITES.filter((site) => site.key !== SITE_KEY).map((site) => `${site.name} at ${site.url}/`).join(", ")} .\n`}
Search: \`GET ${SITE_URL}/.well-known/search?q={query}\` answers Markdown: matching jobs${HAS_PERF ? ", tests" : ""}${isMain ? ", models" : ""} and locations with links.

MCP: a Model Context Protocol server (Streamable HTTP, no sign-in) is at ${MCP_URL}, with tools to read the current status, list jobs, read one job, read history and list locations.`;

const CAVEATS = `## Reading the numbers

- A delay job changes something through the provider's API, then asks every probe location until the change is visible. The run is \`Deployed\` once at least 80% of locations see it, and its length is the time from the API call returning to that moment. \`Pending\` and \`Undeployed\` are runs still in progress, \`Errored\` a run too few locations confirmed, \`API_Error\` a failed API call. Perf and AI runs are \`Success\` or \`Failure\`.
${SITE_KEY === "aws" ? "- Not every delay job is propagation to the edge: \`awsqueue\` is how long a message sent to SQS takes to reach its Lambda function.\n" : ""}${SITE_KEY === "fastly" ? "- Not every delay job is propagation to the edge: \`fastlylogs\` is how long the log line of a request takes to reach us.\n" : ""}${SITE_KEY === "bunny" ? "- Not every delay job is propagation to the edge: \`bunnylogforwarder\` is how far behind log forwarding runs.\n" : ""}${!isMain ? "" : `- Not every delay job is propagation to the edge: \`cron\` is how late a scheduled Worker fires (its run length includes the one-minute interval), \`cert\` is certificate issuance, \`queue\` is how long a message sent to Cloudflare Queues takes to reach its consumer, \`fastlylogs\` is how long the log line of a request at Fastly takes to reach us, and \`analytics\`, \`workeranalytics\`, \`workerlogs\` and \`logpush\` are how far behind those pipelines run.
`}- These are not benchmarks. A delay shows what you would have waited had you made the same change at that moment. Probe locations are in data centers${!isMain ? "." : ` a few milliseconds from Cloudflare.
- AI figures are the time for a full reply to a small fixed-size input; text models are limited to 100 output tokens.`}
- The site is independent and not an official product of any provider it measures.`;

/** The skill an agent can install to learn the API: front matter, then instructions. */
export const SKILL_MD = `---
name: ${SKILL_NAME}
description: ${SKILL_DESCRIPTION}
---

# ${SITE_NAME}

${SITE_SUMMARY}

Use this when someone asks how long a ${PROVIDER} change takes to apply right now, whether propagation is slower than usual, ${HAS_PERF ? "" : "or "}how a delay has moved over time or differs by region${HAS_PERF ? `, or how ${!isMain ? `quickly ${PROVIDER} services answer` : "cloud platforms or Workers AI models compare on response time"}` : ""}. Prefer the API for numbers and link to the website for people to read.

${API_GUIDE}

${SITE_GUIDE}

${CAVEATS}
`;

export interface IndexData {
  jobs: Catalog;
  overall: Overall | null;
}

const count = (value: number | undefined) => (value ?? 0).toLocaleString("en");
const figure = (job: ApiJob) => {
  const { ms, status } = latest(job);
  return ms === null ? status : formatDuration(ms);
};
const mdUrl = (job: ApiJob) => `${jobUrl(job).replace(/\/$/, "")}.md`;
const oneLine = (text: string | undefined) => (text ?? "").replace(/\s+/g, " ").replace(/\|/g, "/").trim();

function rightNow(index: IndexData): string {
  const { jobs, overall } = index;
  const parts = [!isMain
    ? `${jobs.delay.length} delay jobs${HAS_PERF ? ` and ${jobs.perf.length} performance tests` : ""} are running`
    : `${jobs.delay.length} delay jobs, ${jobs.perf.length} performance tests and ${jobs.ai.length} Workers AI models are running`];
  if (overall?.uniqueLocations) parts.push(`from ${overall.uniqueLocations} probe locations`);
  return `Right now: ${parts.join(" ")}.`;
}

/** llms.txt: what the site is and where its parts are, with links to the Markdown versions. */
export function llmsTxt(index: IndexData): string {
  const delay = index.jobs.delay.map((job) => `- [${displayName(job)}](${mdUrl(job)}): latest ${figure(job)}.${job.jobDescription ? ` ${oneLine(job.jobDescription)}` : ""}`);
  return `# ${SITE_NAME}

> ${SITE_SUMMARY}

Base URL: ${SITE_URL}/

${rightNow(index)}

Every page is also served as Markdown: send \`Accept: text/markdown\` or add \`.md\` to its address. The data behind the site is a public, read-only JSON API that needs no key.

## Pages

- [Status](${SITE_URL}/index.md): the current delay and state of every ${PROVIDER} delay job
- [${PROVIDER} Delay](${SITE_URL}/delay.md): every delay job with its latest run and medians
${!HAS_PERF ? "" : `- [Performance](${SITE_URL}/perf.md): ${!isMain ? `response times of ${PROVIDER} services` : `response times of cloud platforms and storage services, compared
- [AI Models](${SITE_URL}/ai.md): latency and errors of Workers AI models
- [Routing](${SITE_URL}/routing.md): how often Cloudflare serves requests from another continent`}
`}- [Locations](${SITE_URL}/locations.md): the probe locations and their state
- [About](${SITE_URL}/about.md): what is measured and how

## For programs

- [Search](${SITE_URL}/.well-known/search?q=dns): \`GET /.well-known/search?q={query}\` finds jobs${HAS_PERF ? ", tests" : ""}${!isMain ? "" : ", models"} and locations; answers Markdown
- [API description (OpenAPI)](${OPENAPI_URL}): the read-only JSON API at ${API_URL}
- [API documentation](${API_DOCS_URL}): the same, browsable
- [MCP server](${MCP_URL}): Model Context Protocol over Streamable HTTP, no sign-in; its card is at ${MCP_URL}/server-card
- [Agent skill](${SITE_URL}/.well-known/agent-skills/${SKILL_NAME}/SKILL.md): how to answer questions with the API
- [Full guide](${SITE_URL}/llms-full.txt): this file with the API guide and every job in one document

## Delay jobs

${delay.join("\n")}

## Optional

- [Source code](${SOURCE_URL})
`;
}

function table(jobs: ApiJob[], heading: string): string {
  const rows = jobs.map((job) => `| [${oneLine(displayName(job))}](${jobUrl(job)}) | \`${job.internalJobName}\` | ${figure(job)} | ${oneLine(job.jobDescription)} |`);
  return `| ${heading} | Name in the API | Latest run | What it measures |\n| --- | --- | --- | --- |\n${rows.join("\n")}`;
}

/** llms-full.txt: the guide, the caveats and every job in one document. */
export function llmsFullTxt(index: IndexData, about: string): string {
  return `# ${SITE_NAME}

> ${SITE_SUMMARY}

Base URL: ${SITE_URL}/

${rightNow(index)}

${API_GUIDE}

${SITE_GUIDE}

${CAVEATS}

## Delay jobs

${table(index.jobs.delay, "Job")}

${!HAS_PERF ? "" : `## Performance tests

${table(index.jobs.perf, "Test")}

`}${!isMain ? "" : `## Workers AI models

${table(index.jobs.ai, "Model")}

`}${about ? `## About the data\n\n${about}\n` : ""}`;
}
