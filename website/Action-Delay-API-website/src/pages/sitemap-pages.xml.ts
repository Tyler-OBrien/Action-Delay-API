// The pages that are always there, and one for each probe location. /digest, the chart embeds under /graph and the old addresses that redirect
// are left out on purpose.

import type { APIRoute } from "astro";
import { locations } from "../lib/agent/data";
import { urlset, XML_HEADERS } from "../lib/sitemap";
import { notOnThisSite } from "../lib/provider";
import { SITE_URL } from "../lib/site";

const PATHS = ["/", "/delay/", "/delay/overview/", "/perf/", "/ai/", "/ai/overview/", "/routing/", "/locations/", "/about/"].filter((path) => !notOnThisSite(path));

export const GET: APIRoute = async () => {
  const places = (await locations()).map((place) => `/locations/${place.locationName}/`).sort();
  return new Response(urlset([...PATHS, ...places].map((path) => ({ loc: `${SITE_URL}${path}` }))), { headers: XML_HEADERS });
};
