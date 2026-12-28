// The sites, one per provider, and which page of another site matches the one being read.

export type SiteKey = "cloudflare" | "bunny" | "google" | "aws" | "azure" | "vercel" | "fastly";
export type Provider = "Cloudflare" | "Bunny" | "Google" | "AWS" | "Azure" | "Vercel" | "Fastly";

/** `perf: false` for a provider without performance tests: its site has no page for them. */
export const SITES: { key: SiteKey; name: string; provider: Provider; url: string; perf?: false }[] = [
  { key: "cloudflare", name: "Cloudflare", provider: "Cloudflare", url: "https://delay.chaika.me" },
  { key: "bunny", name: "Bunny", provider: "Bunny", url: "https://delay.bunny.chaika.me" },
  { key: "google", name: "Google Cloud", provider: "Google", url: "https://delay.gcp.chaika.me" },
  { key: "aws", name: "AWS", provider: "AWS", url: "https://delay.aws.chaika.me" },
  { key: "azure", name: "Azure", provider: "Azure", url: "https://delay.azure.chaika.me" },
  { key: "vercel", name: "Vercel", provider: "Vercel", url: "https://delay.vercel.chaika.me" },
  { key: "fastly", name: "Fastly", provider: "Fastly", url: "https://delay.fastly.chaika.me" },
];

/** Compared with the others, with their job pages on the main site, but no site of their own and not in the switcher. */
export const GUESTS = ["Vultr", "GoDaddy"] as const;
export type ComparedProvider = Provider | (typeof GUESTS)[number];

/** The API's job types that measure how long a change takes. */
export const DELAY_TYPES = ["CloudflareDelay", "BunnyDelay", "GoogleDelay", "AWSDelay", "FastlyDelay", "AzureDelay", "VercelDelay", "VultrDelay", "GoDaddyDelay"];

/** The same kind of change at each provider, measured the same way from the same locations. The switcher uses a provider's first. */
export const SAME_CHANGE: { title: string; jobs: { provider: ComparedProvider; job: string; what: string }[] }[] = [
  {
    title: "Update a DNS record",
    jobs: [
      { provider: "Cloudflare", job: "dns", what: "DNS" },
      { provider: "Bunny", job: "bunnydns", what: "DNS" },
      { provider: "Google", job: "googledns", what: "Cloud DNS" },
      { provider: "AWS", job: "awsdns", what: "Route 53" },
      { provider: "Azure", job: "azuredns", what: "DNS" },
      { provider: "Vercel", job: "verceldns", what: "DNS" },
      { provider: "Vultr", job: "vultrdns", what: "DNS" },
      { provider: "GoDaddy", job: "godaddydns", what: "DNS" },
    ],
  },
  {
    title: "Purge a cached file",
    jobs: [
      { provider: "Cloudflare", job: "purge", what: "Purge by URL" },
      { provider: "Cloudflare", job: "purgetag", what: "Purge by tag" },
      { provider: "Bunny", job: "bunnypurge", what: "Purge by URL" },
      { provider: "Google", job: "googlepurge", what: "Cloud CDN invalidation" },
      { provider: "AWS", job: "awspurge", what: "CloudFront invalidation" },
      { provider: "Azure", job: "azurepurge", what: "Front Door purge" },
      { provider: "Fastly", job: "fastlypurge", what: "Purge by URL" },
      { provider: "Vercel", job: "vercelpurge", what: "Purge by tag" },
    ],
  },
  {
    title: "Change a firewall rule",
    jobs: [
      { provider: "Cloudflare", job: "waf", what: "WAF custom rule" },
      { provider: "Bunny", job: "bunnyshieldrule", what: "Shield custom rule" },
      { provider: "Google", job: "googlearmor", what: "Cloud Armor" },
      { provider: "AWS", job: "awswaf", what: "WAF rule" },
      { provider: "Azure", job: "azurefirewall", what: "Front Door WAF rule" },
      { provider: "Vercel", job: "vercelfirewall", what: "Firewall rule" },
    ],
  },
  {
    title: "Deploy edge code",
    jobs: [
      { provider: "Cloudflare", job: "worker", what: "Workers" },
      { provider: "Bunny", job: "bunnyedgescript", what: "Edge Scripting" },
      { provider: "AWS", job: "awsfunction", what: "CloudFront Functions" },
    ],
  },
  {
    title: "Change a redirect",
    jobs: [
      { provider: "Cloudflare", job: "pagerule", what: "Page Rule" },
      { provider: "Bunny", job: "bunnyedgerule", what: "Edge Rule" },
      { provider: "Google", job: "googlelb", what: "Load balancer URL map" },
      { provider: "Fastly", job: "fastlyconfig", what: "New service version" },
    ],
  },
];

/** Pages every site has at the same address. */
const SHARED = ["/delay/overview/", "/delay/", "/perf/", "/locations/", "/about/"];

/** Where to land on another site: the same page, the same change's job, or the nearest list. */
export function matchingPath(pathname: string, to: Provider): string {
  const path = `${pathname.replace(/\/+$/, "")}/`;
  if (path.startsWith("/job/")) {
    const job = path.slice("/job/".length, -1).toLowerCase();
    const same = SAME_CHANGE.find((change) => change.jobs.some((j) => j.job === job))?.jobs.find((j) => j.provider === to);
    return same ? `/job/${same.job}/` : "/delay/";
  }
  const page = SHARED.find((page) => path.startsWith(page)) ?? "/";
  return page === "/perf/" && SITES.find((site) => site.provider === to)?.perf === false ? "/" : page;
}
