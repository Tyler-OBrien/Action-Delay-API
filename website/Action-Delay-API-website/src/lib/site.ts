// What the site is called and where it and its API live, for everything that has to write a full URL:
// canonical links, the sitemap, llms.txt and the files agents discover the site through.

import { API_URL, forSite, HAS_PERF, isMain, SITE } from "./provider";

export const SITE_URL = SITE.url;
export const SITE_NAME = isMain ? "Action-Delay-API" : `Action-Delay-API for ${SITE.name}`;
export const SITE_DESCRIPTION = isMain
  ? "Live propagation delay of Cloudflare configuration changes, plus performance and Workers AI latency, measured from probe locations worldwide."
  : `Live propagation delay of ${SITE.name} configuration changes${HAS_PERF ? `, plus response times of ${SITE.name} services` : ""}, measured from probe locations worldwide.`;
export const SITE_SUMMARY = forSite({
  cloudflare: "Action-Delay-API makes a real change through the Cloudflare API about once a minute (a DNS record, a Worker " +
    "deploy, a WAF rule, a cache purge and more) and times how long it takes to become visible at the edge from " +
    "probe locations around the world. It also measures response times of cloud platforms and storage services, " +
    "and the latency and errors of Workers AI models. It is independently run and not a Cloudflare product.",
  bunny: "Action-Delay-API makes a real change through the Bunny (bunny.net) API about once a minute (a DNS record, an " +
    "edge script, an edge rule, a Shield WAF rule, a cache purge, a storage upload) and times how long it takes to " +
    "become visible at the edge from probe locations around the world. It also measures response times of Bunny's Edge " +
    "Scripting, storage and database. It is independently run and not a Bunny product.",
  google: "Action-Delay-API makes a real change through the Google Cloud API every few minutes (a Cloud DNS record, a " +
    "load balancer's URL map, a Cloud Armor rule, a Cloud CDN purge) and times how long it takes to become visible from probe locations " +
    "around the world. It also measures response times of Cloud Run, Cloud Storage and Cloud SQL. It is " +
    "independently run and not a Google product.",
  aws: "Action-Delay-API makes a real change through the AWS API every few minutes (a Route 53 record, a " +
    "CloudFront function, a CloudFront purge, an AWS WAF rule) and times how long it takes to become visible from probe locations " +
    "around the world. It also measures response times of Lambda, S3 and CloudFront Functions. It is " +
    "independently run and not an AWS product.",
  azure: "Action-Delay-API makes a real change through the Azure API every few minutes (a DNS record, a Front Door cache purge, a " +
    "Front Door firewall rule), then measures how long it takes to be visible from probe locations around the " +
    "world. It is independently run and not a Microsoft product.",
  vercel: "Action-Delay-API makes a real change through the Vercel API every few minutes (a DNS record, a cache purge by tag, a " +
    "firewall rule) and times how long it takes to become visible from probe locations around the " +
    "world. It is independently run and not a Vercel product.",
  fastly: "Action-Delay-API makes a real change through the Fastly API every few minutes (a new version of a service, a " +
    "dictionary value, a cache purge) and times how long it takes to become visible from probe locations around the " +
    "world. It also measures log delivery and response times of Compute, the CDN, KV storage and Object Storage. It is " +
    "independently run and not a Fastly product.",
});

/** The public API. It is read-only, needs no key and answers JSON. */
export { API_URL };
export const OPENAPI_URL = `${API_URL}/swagger/v1/swagger.json`;
export const API_DOCS_URL = `${API_URL}/swagger/index.html`;
export const SOURCE_URL = "https://github.com/Tyler-OBrien/Action-Delay-API";

export const SEARCH_ENDPOINT = `${SITE_URL}/.well-known/search?q={query}`;
export const SEARCH_INSTRUCTIONS =
  `Use this search API to find delay jobs${HAS_PERF ? ", performance tests" : ""}${isMain ? ", Workers AI models" : ""} and probe locations on this site ` +
  "by name, instead of crawling individual pages. Results are returned in Markdown.";
export const MCP_URL = `${SITE_URL}/mcp`;

/** A path that names a file rather than a page. Job names can end in ".5" or ".2", so only known endings count. */
export function isFilePath(pathname: string): boolean {
  return /\.(xml|txt|json|md|png|jpe?g|gif|svg|ico|webp|avif|js|mjs|css|map|woff2?|ttf|webmanifest|pdf|html?)$/i.test(pathname);
}

/** A full URL for a path on the site. */
export function absolute(path: string): string {
  return path.startsWith("http") ? path : `${SITE_URL}${path.startsWith("/") ? "" : "/"}${path}`;
}

/** The canonical form of a page's path: no query, one trailing slash. */
export function canonicalPath(pathname: string): string {
  if (pathname === "" || pathname === "/") return "/";
  return isFilePath(pathname) ? pathname : `${pathname.replace(/\/+$/, "")}/`;
}

/** The address of a page's Markdown version: /about/ is /about.md, and the home page /index.md. */
export function markdownPath(pathname: string): string {
  const path = canonicalPath(pathname);
  return path === "/" ? "/index.md" : `${path.replace(/\/$/, "")}.md`;
}

/** JSON-LD for one job's page: what the page is and where it sits in the site. */
export function jobStructured(section: { name: string; path: string }, job: { jobName?: string; jobDescription?: string }, pathname: string): Record<string, unknown>[] {
  const url = absolute(canonicalPath(pathname));
  const name = job.jobName ?? "";
  return [
    { "@type": "WebPage", name, url, ...(job.jobDescription ? { description: job.jobDescription } : {}), isPartOf: { "@type": "WebSite", name: SITE_NAME, url: `${SITE_URL}/` } },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: section.name, item: absolute(section.path) },
        { "@type": "ListItem", position: 2, name, item: url },
      ],
    },
  ];
}
