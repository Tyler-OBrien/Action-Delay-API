import type { APIRoute } from "astro";
import { sitemapIndex, XML_HEADERS } from "../lib/sitemap";
import { SITE_URL } from "../lib/site";

export const GET: APIRoute = () => new Response(sitemapIndex([`${SITE_URL}/sitemap-pages.xml`, `${SITE_URL}/sitemap-jobs.xml`]), { headers: XML_HEADERS });
