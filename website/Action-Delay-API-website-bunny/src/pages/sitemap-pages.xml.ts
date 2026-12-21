// The pages that are always there. The chart embeds under /graph, /status (the home page again) and the test
// page are left out on purpose.

import type { APIRoute } from "astro";
import { urlset, XML_HEADERS } from "../lib/sitemap";
import { SITE_URL } from "../lib/site";

const PATHS = ["/", "/delay/", "/delay/overview/", "/perf/", "/locations/", "/about/"];

export const GET: APIRoute = () => new Response(urlset(PATHS.map((path) => ({ loc: `${SITE_URL}${path}` }))), { headers: XML_HEADERS });
