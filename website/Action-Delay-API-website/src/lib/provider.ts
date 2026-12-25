// Which site this build is. The same code makes delay.chaika.me (Cloudflare) and delay.gcp.chaika.me (Google Cloud):
// astro.config.mjs sets __SITE__ from CLOUDFLARE_ENV, which also picks the Worker in wrangler.toml. The Google site
// has the pages that make sense for any provider; Workers AI, routing and the comparison tool stay on the main one.

import { SITES, type SiteKey } from "../data/sites";

declare const __SITE__: string | undefined;

/** Undefined in the Node test scripts, which test the main site. */
export const SITE_KEY: SiteKey = typeof __SITE__ !== "undefined" && __SITE__ === "google" ? "google" : "cloudflare";
export const isGoogle = SITE_KEY === "google";
export const SITE = SITES.find((site) => site.key === SITE_KEY)!;
/** The provider as the pages write it. */
export const PROVIDER = SITE.name;
/** The API's type for this provider's delay jobs. */
export const DELAY_TYPE = isGoogle ? "GoogleDelay" : "CloudflareDelay";
/** What a job shows while the provider's API keeps failing. */
export const API_ERROR = isGoogle ? "API Error" : "CF API Error";
/** A delay job that runs every few minutes at most from every location: stands for "is this location reporting". */
export const STEADY_JOB = isGoogle ? { job: "googledns", what: "Cloud DNS updates" } : { job: "worker", what: "Worker deploys" };
/** Performance tests this site lists and has pages for. */
export const ownPerfTest = (internalJobName: string) => !isGoogle || internalJobName.toLowerCase().startsWith("googlecloud-");

/** Pages and endpoints that only the main site has. */
const MAIN_ONLY = /^\/(ai|routing|routing-beta|routing-digest|digest|compare)(\/|\.md$|$)|^\/api\/(compare|digest|routing-live|routing-summary|served-from)(\/|$)/;
export const notOnThisSite = (pathname: string) => isGoogle && MAIN_ONLY.test(pathname);
