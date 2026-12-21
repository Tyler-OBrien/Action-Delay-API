// Everything on the site may be crawled, indexed, quoted and trained on. The crawlers are named so that nobody
// has to guess whether the wildcard was meant for them.

import type { APIRoute } from "astro";
import { SITE_URL } from "../lib/site";

const AI_CRAWLERS = [
  // search
  "OAI-SearchBot", "Claude-SearchBot", "PerplexityBot", "Amzn-SearchBot", "DuckAssistBot", "Meta-WebIndexer",
  // training
  "GPTBot", "ClaudeBot", "Google-Extended", "Applebot-Extended", "CCBot", "Bytespider", "Amazonbot", "meta-externalagent",
  // fetching for a person
  "ChatGPT-User", "Claude-User", "Perplexity-User", "Amzn-User", "Meta-ExternalFetcher", "MistralAI-User",
];

export const GET: APIRoute = () => {
  const signal = "Content-Signal: search=yes, ai-input=yes, ai-train=yes";
  const body = [
    "# Action-Delay-API for Bunny: everything here is public. Crawl, index, quote and train on any of it.",
    "# A guide for programs is at /llms.txt, and every page is served as Markdown with Accept: text/markdown.",
    "",
    "User-agent: *",
    "Allow: /",
    signal,
    "",
    ...AI_CRAWLERS.map((name) => `User-agent: ${name}`),
    "Allow: /",
    signal,
    "",
    `Sitemap: ${SITE_URL}/sitemap.xml`,
    `Agentmap: ${SITE_URL}/.well-known/ai-catalog.json`,
    "",
  ].join("\n");
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=3600" } });
};
