// Three things every request passes through:
//  - the files and endpoints agents discover the site by (/.well-known/..., /mcp), which are not pages;
//  - Markdown: a page asked for with Accept: text/markdown, or at its address with .md added, is rendered as
//    usual and then turned into Markdown;
//  - on HTML pages, the Link headers that point at all of the above.

import { defineMiddleware } from "astro:middleware";
import { agentRoute } from "./lib/agent/wellKnown";
import { notOnThisSite } from "./lib/provider";
import { htmlToMarkdown, markdownDocument, prefersMarkdown } from "./lib/markdown";
import { absolute, API_DOCS_URL, canonicalPath, isFilePath, markdownPath, OPENAPI_URL, SEARCH_ENDPOINT, SEARCH_INSTRUCTIONS, SITE_URL } from "./lib/site";

const DISCOVERY_LINKS = [
  '</.well-known/api-catalog>; rel="api-catalog"',
  '</.well-known/ai-catalog.json>; rel="ai-catalog"',
  `<${OPENAPI_URL}>; rel="service-desc"; type="application/json"`,
  `<${API_DOCS_URL}>; rel="service-doc"; type="text/html"`,
  '</llms.txt>; rel="describedby"; type="text/plain"',
  '</sitemap.xml>; rel="sitemap"; type="application/xml"',
];

/** Paths that are data, files or chart embeds, never a page with a Markdown version. */
const NOT_PAGES = /^\/(api|assets|graph|_astro|_server-islands|mcp)(\/|$)/;

export const onRequest = defineMiddleware(async (context, next) => {
  const { request, url } = context;
  const agent = await agentRoute(request, url);
  if (agent) return agent;

  const path = url.pathname;
  if (notOnThisSite(path)) return path.startsWith("/api/") ? Response.json({ error: "not found" }, { status: 404 }) : next("/404");
  if (request.method !== "GET" || NOT_PAGES.test(path)) return next();

  // /about.md is /about/ as Markdown, /index.md the home page
  let pagePath: string | null = null;
  if (path.endsWith(".md")) {
    const bare = path.slice(0, -3);
    pagePath = bare === "/index" || bare === "" ? "/" : `${bare}/`;
  } else if (!isFilePath(path) && prefersMarkdown(request.headers.get("accept"))) {
    pagePath = path;
  }

  if (pagePath === null) {
    const response = await next();
    if ((response.headers.get("content-type") ?? "").includes("text/html")) {
      response.headers.append("vary", "Accept");
      const canonical = canonicalPath(path);
      response.headers.append("link", [...DISCOVERY_LINKS, `<${markdownPath(canonical)}>; rel="alternate"; type="text/markdown"`].join(", "));
    }
    return response;
  }

  const page = await next(pagePath === path ? undefined : new Request(new URL(`${pagePath}${url.search}`, url), { headers: request.headers }));
  // A redirect, or something that isn't a page, goes back as it is
  if (!(page.headers.get("content-type") ?? "").includes("text/html")) return page;
  const canonical = absolute(canonicalPath(pagePath));
  const converted = htmlToMarkdown(await page.text(), SITE_URL);
  const body = markdownDocument(converted, canonical, { instructions: SEARCH_INSTRUCTIONS, endpoint: SEARCH_ENDPOINT });
  const headers = new Headers({
    "content-type": "text/markdown; charset=utf-8",
    vary: "Accept",
    "x-markdown-tokens": String(Math.ceil(body.length / 4)),
    link: `<${canonical}>; rel="canonical"`,
    "access-control-allow-origin": "*",
  });
  const cache = page.headers.get("cache-control");
  if (cache) headers.set("cache-control", cache);
  const robots = page.headers.get("x-robots-tag");
  if (robots) headers.set("x-robots-tag", robots);
  return new Response(body, { status: page.status, headers });
});
