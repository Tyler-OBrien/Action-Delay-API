// The sites, one per provider, and which page of another site matches the one being read.

export type SiteKey = "cloudflare" | "bunny" | "google" | "aws";
export type Provider = "Cloudflare" | "Bunny" | "Google" | "AWS";

export const SITES: { key: SiteKey; name: string; provider: Provider; url: string }[] = [
  { key: "cloudflare", name: "Cloudflare", provider: "Cloudflare", url: "https://delay.chaika.me" },
  { key: "bunny", name: "Bunny", provider: "Bunny", url: "https://delay.bunny.chaika.me" },
  { key: "google", name: "Google Cloud", provider: "Google", url: "https://delay.gcp.chaika.me" },
  { key: "aws", name: "AWS", provider: "AWS", url: "https://delay.aws.chaika.me" },
];

/** Compared with the others, with their job pages on the main site, but no site of their own and not in the switcher. */
export const GUESTS = ["Fastly", "Azure", "Vercel", "Vultr"] as const;
export type ComparedProvider = Provider | (typeof GUESTS)[number];

/** The API's job types that measure how long a change takes. */
export const DELAY_TYPES = ["CloudflareDelay", "BunnyDelay", "GoogleDelay", "AWSDelay", "FastlyDelay", "AzureDelay", "VercelDelay", "VultrDelay"];

/** The same kind of change at each provider, measured the same way from the same locations. */
export const SAME_CHANGE: { title: string; jobs: Partial<Record<ComparedProvider, { job: string; what: string }>> }[] = [
  { title: "Update a DNS record", jobs: { Cloudflare: { job: "dns", what: "DNS" }, Bunny: { job: "bunnydns", what: "DNS" }, Google: { job: "googledns", what: "Cloud DNS" }, AWS: { job: "awsdns", what: "Route 53" }, Azure: { job: "azuredns", what: "DNS" }, Vercel: { job: "verceldns", what: "DNS" }, Vultr: { job: "vultrdns", what: "DNS" } } },
  { title: "Purge a cached file", jobs: { Cloudflare: { job: "purge", what: "Purge by URL" }, Bunny: { job: "bunnypurge", what: "Purge by URL" }, Google: { job: "googlepurge", what: "Cloud CDN invalidation" }, AWS: { job: "awspurge", what: "CloudFront invalidation" }, Fastly: { job: "fastlypurge", what: "Purge by URL" }, Vercel: { job: "vercelpurge", what: "Purge by tag" } } },
  { title: "Change a firewall rule", jobs: { Cloudflare: { job: "waf", what: "WAF custom rule" }, Bunny: { job: "bunnyshieldrule", what: "Shield custom rule" }, Google: { job: "googlearmor", what: "Cloud Armor" }, AWS: { job: "awswaf", what: "WAF rule" }, Vercel: { job: "vercelfirewall", what: "Firewall rule" } } },
  { title: "Deploy edge code", jobs: { Cloudflare: { job: "worker", what: "Workers" }, Bunny: { job: "bunnyedgescript", what: "Edge Scripting" }, AWS: { job: "awsfunction", what: "CloudFront Functions" } } },
  { title: "Change a redirect", jobs: { Cloudflare: { job: "pagerule", what: "Page Rule" }, Bunny: { job: "bunnyedgerule", what: "Edge Rule" }, Google: { job: "googlelb", what: "Load balancer URL map" }, Vercel: { job: "vercelredirect", what: "Firewall redirect" } } },
];

/** Pages every site has at the same address. */
const SHARED = ["/delay/overview/", "/delay/", "/perf/", "/locations/", "/about/"];

/** Where to land on another site: the same page, the same change's job, or the nearest list. */
export function matchingPath(pathname: string, to: Provider): string {
  const path = `${pathname.replace(/\/+$/, "")}/`;
  if (path.startsWith("/job/")) {
    const job = path.slice("/job/".length, -1).toLowerCase();
    const same = SAME_CHANGE.find((change) => Object.values(change.jobs).some((j) => j.job === job))?.jobs[to];
    return same ? `/job/${same.job}/` : "/delay/";
  }
  return SHARED.find((page) => path.startsWith(page)) ?? "/";
}
