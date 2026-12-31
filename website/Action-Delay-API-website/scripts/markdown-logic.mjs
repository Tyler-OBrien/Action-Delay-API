// Checks for the HTML-to-Markdown converter, the path helpers behind the .md addresses, and what /mcp accepts.
// Run with: pnpm test:markdown

import assert from "node:assert/strict";
import { mcpResponse } from "../src/lib/agent/mcp.ts";
import { htmlToMarkdown, markdownDocument, prefersMarkdown } from "../src/lib/markdown.ts";
import { canonicalPath, isFilePath, markdownPath } from "../src/lib/site.ts";
import { sitemapIndex, urlset } from "../src/lib/sitemap.ts";

let passed = 0;
const test = (name, run) => {
  try {
    run();
    passed += 1;
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
};

const ORIGIN = "https://delay.chaika.me";
const page = (main) =>
  `<html><head><title>Worker Script Delay Job | Action-Delay-API</title><meta name="description" content="Deploys &amp; waits"></head>
   <body><nav><a href="/">Status</a></nav><main id="main-content">${main}</main><footer>Made with Astro</footer></body></html>`;

test("keeps the main content and drops the furniture", () => {
  const result = htmlToMarkdown(page(`<h1>Workers</h1><p>Delay is <strong>low</strong> now, see <a href="/about/#method">how</a>.</p><script>var a = "<p>no</p>";</script><button>7d</button>`), ORIGIN);
  assert.equal(result.title, "Worker Script Delay Job | Action-Delay-API");
  assert.equal(result.description, "Deploys & waits");
  assert.equal(result.markdown, "# Workers\n\nDelay is **low** now, see [how](https://delay.chaika.me/about/#method).");
});

test("writes tables, lists and definition lists", () => {
  const result = htmlToMarkdown(
    page(`<table><thead><tr><th>Job</th><th class="num">Median</th></tr></thead><tbody><tr><td><a href="/job/dns">A | B</a></td><td>3.7 s</td></tr></tbody></table>
      <ul><li>One</li><li>Two</li></ul><dl><div><dt>Locations</dt><dd>66</dd></div></dl>`),
    ORIGIN
  );
  assert.equal(result.markdown, "| Job | Median |\n| --- | --- |\n| [A \\| B](https://delay.chaika.me/job/dns) | 3.7 s |\n\n- One\n\n- Two\n\n**Locations:** 66");
});

test("keeps neighbouring figures apart", () => {
  const result = htmlToMarkdown(page(`<a href="/job/worker"><span>Workers Deploy Delay</span><span>1.87 s</span><span>Normal</span></a>`), ORIGIN);
  assert.equal(result.markdown, "[Workers Deploy Delay 1.87 s Normal](https://delay.chaika.me/job/worker)");
});

test("keeps a link that wraps blocks on one line", () => {
  const result = htmlToMarkdown(page(`<a href="/job/dns"><span>DNS</span><div><div>3.70 s</div><p>Normal</p></div></a><a href="/job/waf"><div>WAF</div></a>`), ORIGIN);
  assert.equal(result.markdown, "[DNS 3.70 s Normal](https://delay.chaika.me/job/dns) [WAF](https://delay.chaika.me/job/waf)");
});

test("leaves out what only a browser fills in", () => {
  const result = htmlToMarkdown(page(`<p>Delay</p><span role="status" id="ws">Live updates: disconnected</span><p>Name <span class="w-4 cursor-help" title="How it works">?</span></p>`), ORIGIN);
  assert.equal(result.markdown, "Delay\n\nName");
});

test("reads past an island whose attributes hold markup", () => {
  const result = htmlToMarkdown(page(`<astro-island props="{&quot;a&quot;:&quot;<b>&quot;}" opts='{"x":">"}'><h3>Median</h3><svg><path d="M0 0"/></svg></astro-island>`), ORIGIN);
  assert.equal(result.markdown, "### Median");
});

test("drops a link around nothing but an icon", () => {
  const result = htmlToMarkdown(page(`<p>Before</p><a href="/x"><svg><path d="M0 0"/></svg></a><p>After</p>`), ORIGIN);
  assert.equal(result.markdown, "Before\n\nAfter");
});

test("opens a document with front matter", () => {
  const text = markdownDocument({ title: 'A "quoted" title', description: "", markdown: "# Hello" }, `${ORIGIN}/`, { instructions: "Search here.", endpoint: `${ORIGIN}/.well-known/search?q={query}` });
  assert.ok(text.startsWith('---\ntitle: "A \\"quoted\\" title"\nurl: "https://delay.chaika.me/"\nagent:\n'));
  assert.ok(text.includes("\n---\n\n# Hello\n"));
});

test("follows the Accept header", () => {
  assert.equal(prefersMarkdown("text/markdown"), true);
  assert.equal(prefersMarkdown("text/markdown, text/html;q=0.9"), true);
  assert.equal(prefersMarkdown("text/html,application/xhtml+xml,*/*;q=0.8"), false);
  assert.equal(prefersMarkdown("text/html, text/markdown;q=0.5"), false);
  assert.equal(prefersMarkdown("text/markdown;q=0"), false);
  assert.equal(prefersMarkdown(null), false);
});

test("a model name ending in a version is a page, not a file", () => {
  assert.equal(isFilePath("/ai/@cf/baai/bge-base-en-v1.5"), false);
  assert.equal(isFilePath("/ai/@hf/mistral/mistral-7b-instruct-v0.2"), false);
  assert.equal(isFilePath("/sitemap.xml"), true);
  assert.equal(isFilePath("/og.png"), true);
  assert.equal(canonicalPath("/ai/@cf/baai/bge-base-en-v1.5"), "/ai/@cf/baai/bge-base-en-v1.5/");
  assert.equal(markdownPath("/ai/@cf/baai/bge-base-en-v1.5/"), "/ai/@cf/baai/bge-base-en-v1.5.md");
});

test("canonical and markdown paths", () => {
  assert.equal(canonicalPath("/"), "/");
  assert.equal(canonicalPath("/delay"), "/delay/");
  assert.equal(canonicalPath("/job/worker//"), "/job/worker/");
  assert.equal(markdownPath("/"), "/index.md");
  assert.equal(markdownPath("/about/"), "/about.md");
});

test("sitemap XML escapes its addresses", () => {
  assert.ok(urlset([{ loc: `${ORIGIN}/ai/a&b/` }]).includes("<loc>https://delay.chaika.me/ai/a&amp;b/</loc>"));
  assert.ok(sitemapIndex([`${ORIGIN}/sitemap-pages.xml`]).includes("<sitemap><loc>https://delay.chaika.me/sitemap-pages.xml</loc></sitemap>"));
});

const ping = (id) => ({ jsonrpc: "2.0", id, method: "ping" });
const pings = (count) => JSON.stringify(Array.from({ length: count }, (_, id) => ping(id)));
for (const [name, body, status, expected] of [
  ["one message", JSON.stringify(ping(1)), 200, '"result":{}'],
  ["a list of 5", pings(5), 200, '"id":4'],
  ["a list of 6", pings(6), 400, "at most 5"],
  ["more than 64 KB", JSON.stringify({ ...ping(1), params: { a: "a".repeat(64 * 1024) } }), 400, "too large"],
  ["not JSON", "{", 400, "Parse error"],
]) {
  const response = await mcpResponse(new Request(`${ORIGIN}/mcp`, { method: "POST", body }));
  const text = await response.text();
  test(`/mcp: ${name}`, () => {
    assert.equal(response.status, status);
    assert.ok(text.includes(expected), text);
  });
}

console.log(`markdown: ${passed} checks passed`);
