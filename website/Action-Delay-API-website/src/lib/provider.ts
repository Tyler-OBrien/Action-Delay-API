// Which site this build is. The same code makes delay.chaika.me (Cloudflare), delay.gcp.chaika.me (Google Cloud),
// delay.aws.chaika.me (AWS), delay.azure.chaika.me (Azure), delay.vercel.chaika.me (Vercel), delay.fastly.chaika.me (Fastly) and delay.bunny.chaika.me (Bunny): astro.config.mjs sets
// __SITE__ from CLOUDFLARE_ENV, which also picks the Worker in wrangler.toml. Bunny's runs on Bunny Edge Scripting instead. The others have the pages that
// make sense for any provider; Workers AI, routing and the comparison tool stay on the main one.

import { SITES, type SiteKey } from "../data/sites";

declare const __SITE__: SiteKey | undefined;

/** Undefined in the Node test scripts, which test the main site. */
export const SITE_KEY: SiteKey = typeof __SITE__ !== "undefined" ? __SITE__ : "cloudflare";
/** The main site has every page; the others are about one provider. */
export const isMain = SITE_KEY === "cloudflare";
/** The one of these that belongs to this site. */
export const forSite = <T>(values: Record<SiteKey, T>): T => values[SITE_KEY];
export const SITE = SITES.find((site) => site.key === SITE_KEY)!;
/** The provider as the pages write it. */
export const PROVIDER = SITE.name;
/** The API. Bunny's site reads it through its own host name, so its visitors only talk to Bunny. */
export const API_URL = SITE_KEY === "bunny" ? "https://api.bunny.chaika.me" : "https://delay.cloudflare.chaika.me";
/** The API's type for this provider's delay jobs. */
export const DELAY_TYPE = `${SITE.provider}Delay`;
/** What a job shows while the provider's API keeps failing. */
export const API_ERROR = isMain ? "CF API Error" : "API Error";
/** A delay job that runs every few minutes at most from every location: stands for "is this location reporting". */
export const STEADY_JOB = forSite({
  cloudflare: { job: "worker", what: "Worker deploys" },
  bunny: { job: "bunnyedgerule", what: "Edge rule updates" },
  google: { job: "googledns", what: "Cloud DNS updates" },
  aws: { job: "awsdns", what: "Route 53 updates" },
  azure: { job: "azuredns", what: "DNS updates" },
  vercel: { job: "verceldns", what: "DNS updates" },
  fastly: { job: "fastlypurge", what: "Cache purges" },
});
const PERF_PREFIX = forSite({ cloudflare: "", bunny: "bunny-", google: "googlecloud-", aws: "aws-", azure: "azure-", vercel: "vercel-", fastly: "fastly-" });
/** Whether there are any performance tests of this provider. */
export const HAS_PERF = SITE.perf !== false;
/** Performance tests this site lists and has pages for. */
export const ownPerfTest = (internalJobName: string) => internalJobName.toLowerCase().startsWith(PERF_PREFIX);

/** Pages and endpoints that only the main site has. /api/compare itself is on all of them: job pages draw charts from it. */
const MAIN_ONLY = /^\/(ai|routing|routing-beta|routing-digest|digest|clouds|compare)(\/|\.md$|$)|^\/api\/(compare\/.+|digest|routing-live|routing-summary|served-from)(\/|$)/;
const PERF = /^\/perf(\/|\.md$|$)/;
export const notOnThisSite = (pathname: string) => (!isMain && MAIN_ONLY.test(pathname)) || (!HAS_PERF && PERF.test(pathname));
