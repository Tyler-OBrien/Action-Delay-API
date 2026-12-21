// llms.txt with everything inline: the API guide, every job, and the About page's account of what is measured,
// read from the page itself so the two can't disagree.

import type { APIRoute } from "astro";
import { catalog, overall } from "../lib/agent/data";
import { llmsFullTxt } from "../lib/agent/docs";
import { htmlToMarkdown } from "../lib/markdown";
import { SITE_URL } from "../lib/site";

export const GET: APIRoute = async (context) => {
  const [jobs, totals, aboutPage] = await Promise.all([catalog(), overall(), context.rewrite("/about/").then((response) => response.text()).catch(() => "")]);
  // The page's own headings sit one level down in this document
  const about = aboutPage ? htmlToMarkdown(aboutPage, SITE_URL).markdown.replace(/^# .*\n+/, "").replace(/^(#+) /gm, "#$1 ") : "";
  return new Response(llmsFullTxt({ jobs, overall: totals }, about), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=300", "access-control-allow-origin": "*" } });
};
