// Site search for agents: GET /.well-known/search?q=... answers Markdown with the jobs, tests, models, locations
// and pages that match, so one request replaces crawling the lists.

import { formatDuration } from "../duration";
import { forSite, HAS_PERF, isMain, notOnThisSite, PROVIDER } from "../provider";
import { SITE_URL } from "../site";
import { catalog, displayName, jobUrl, latest, locations, type ApiJob } from "./data";

const HEADERS = {
  "content-type": "text/markdown; charset=utf-8",
  "accept-query": "application/x-www-form-urlencoded",
  "access-control-allow-origin": "*",
  "cache-control": "public, max-age=30",
};

const PAGES = [
  { path: "/", title: "Status", about: `current delay and state of every ${PROVIDER} delay job, status, overview, home` },
  { path: "/delay/", title: `${PROVIDER} Delay`, about: forSite({ cloudflare: "delay jobs, propagation, dns, workers, waf, rules, cache purge, certificates, analytics", bunny: "delay jobs, propagation, dns, edge script, edge rule, shield, waf, cache purge, storage replication, log forwarding", google: "delay jobs, propagation, cloud dns, load balancer, url map, cloud armor, waf, rules, cloud cdn, cache, purge", aws: "delay jobs, propagation, route 53, dns, cloudfront, functions, waf, rules, cache, purge, invalidation", azure: "delay jobs, propagation, dns, front door, cache purge, waf, firewall, rules", vercel: "delay jobs, propagation, dns, cache purge, tag, firewall, waf, rules", fastly: "delay jobs, propagation, config, service version, dictionary, redirect, cache purge, logs" }) },
  { path: "/perf/", title: "Performance", about: forSite({ cloudflare: "performance tests, compare cloud platforms, storage, r2, kv, d1, s3, latency", bunny: "performance tests, edge scripting, bunny storage, s3, database, latency", google: "performance tests, cloud run, cloud storage, gcs, cloud sql, latency", aws: "performance tests, lambda, s3, storage, cloudfront functions, latency", azure: "performance tests, front door, static file, blob storage, container apps, latency", vercel: "performance tests, static file, edge functions, latency", fastly: "performance tests, compute, cdn, static file, kv, object storage, http3, latency" }) },
  { path: "/ai/", title: "AI Models", about: "workers ai models, llm latency, errors, inference" },
  { path: "/routing/", title: "Routing", about: "cloudflare routing, rerouting, served from another continent, plans, colo" },
  { path: "/locations/", title: "Locations", about: "probe locations, agents, data centers, providers" },
  { path: "/about/", title: "About", about: "about, method, how it is measured, creator, contact" },
].filter((page) => !notOnThisSite(page.path));

const MOST = 15;

export async function searchMarkdown(query: string): Promise<string> {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (...texts: (string | undefined)[]) => {
    const text = texts.filter(Boolean).join(" ").toLowerCase();
    return words.every((word) => text.includes(word));
  };
  const [jobs, places] = await Promise.all([catalog(), locations()]);

  const lines = ["# Search results", "", `For "${query.replace(/[\r\n]+/g, " ")}" on ${SITE_URL}.`];
  let found = 0;
  const section = (title: string, list: ApiJob[]) => {
    // A match in the name counts for more than one in the description
    const named = list.filter((job) => matches(job.jobName, job.internalJobName));
    const described = list.filter((job) => !named.includes(job) && matches(job.jobName, job.internalJobName, job.jobDescription));
    const hits = [...named, ...described];
    if (!hits.length) return;
    found += hits.length;
    lines.push("", `## ${title} (${hits.length} match${hits.length === 1 ? "" : "es"})`, "");
    for (const job of hits.slice(0, MOST)) {
      const { ms, status } = latest(job);
      const description = (job.jobDescription ?? "").replace(/\s+/g, " ").trim();
      lines.push(`- [${displayName(job)}](${jobUrl(job)}) (\`${job.internalJobName}\`): latest ${ms === null ? status : formatDuration(ms)}.${description ? ` ${description}` : ""}`);
    }
    if (hits.length > MOST) lines.push(`- and ${hits.length - MOST} more; narrow the query.`);
  };
  section("Delay jobs", jobs.delay);
  section("Performance tests", jobs.perf);
  section("Workers AI models", jobs.ai);

  const foundPlaces = places.filter((place) => matches(place.locationName, place.friendlyLocationName, place.provider, place.iata, place.friendlyRegionName));
  if (foundPlaces.length) {
    found += foundPlaces.length;
    lines.push("", `## Probe locations (${foundPlaces.length} match${foundPlaces.length === 1 ? "" : "es"})`, "");
    lines.push(...foundPlaces.slice(0, MOST).map((place) => `- [${place.locationName}](${SITE_URL}/locations/${place.locationName}/): ${place.friendlyLocationName ?? ""} (${place.friendlyRegionName ?? "?"}), hosted by ${place.provider ?? "unknown"}`));
    lines.push("", `All locations: ${SITE_URL}/locations/`);
  }

  const foundPages = PAGES.filter((page) => matches(page.title, page.about));
  if (foundPages.length) {
    found += foundPages.length;
    lines.push("", "## Pages", "", ...foundPages.map((page) => `- [${page.title}](${SITE_URL}${page.path})`));
  }
  if (!found) lines.push("", `Nothing matched. Names are matched word by word: try ${forSite({ bunny: "a product (dns, storage, edge script, purge)", google: "a product (dns, armor, run, storage)", aws: "a product (dns, waf, lambda, storage)", azure: "a product (dns, front door, purge, firewall)", vercel: "a product (dns, purge, firewall)", fastly: "a product (config, dictionary, purge, storage)", cloudflare: "a product (dns, worker, r2, kv), a provider (bunny, aws), a model name" })} or an airport code.`);
  return `${lines.join("\n")}\n`;
}

export async function searchResponse(url: URL): Promise<Response> {
  const query = (url.searchParams.get("q") ?? "").trim().slice(0, 200);
  if (!query) {
    return new Response(`# Search results\n\nGive a query: \`/.well-known/search?q={query}\`. It finds delay jobs${HAS_PERF ? ", performance tests" : ""}${isMain ? ", Workers AI models" : ""} and probe locations by name.\n`, { status: 400, headers: HEADERS });
  }
  try {
    return new Response(await searchMarkdown(query), { headers: HEADERS });
  } catch {
    return new Response("# Search results\n\nSearch is unavailable right now. Try again shortly.\n", { status: 503, headers: { ...HEADERS, "retry-after": "30", "cache-control": "no-store" } });
  }
}
