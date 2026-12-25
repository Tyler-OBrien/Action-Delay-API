// The three sites, one per provider, and which page of another site matches the one being read. Plain data and no
// imports: the Bunny site has a copy of this file, so keep the two the same.

export type SiteKey = "cloudflare" | "bunny" | "google";
export type Provider = "Cloudflare" | "Bunny" | "Google";

export const SITES: { key: SiteKey; name: string; provider: Provider; url: string }[] = [
  { key: "cloudflare", name: "Cloudflare", provider: "Cloudflare", url: "https://delay.chaika.me" },
  { key: "bunny", name: "Bunny", provider: "Bunny", url: "https://delay.bunny.chaika.me" },
  { key: "google", name: "Google Cloud", provider: "Google", url: "https://delay.gcp.chaika.me" },
];

/** The same kind of change at each provider, measured the same way from the same locations. */
export const SAME_CHANGE: { title: string; jobs: Partial<Record<Provider, { job: string; what: string }>> }[] = [
  { title: "Update a DNS record", jobs: { Cloudflare: { job: "dns", what: "DNS" }, Bunny: { job: "bunnydns", what: "DNS" }, Google: { job: "googledns", what: "Cloud DNS" } } },
  { title: "Purge a cached file", jobs: { Cloudflare: { job: "purge", what: "Purge by URL" }, Bunny: { job: "bunnypurge", what: "Purge by URL" }, Google: { job: "googlepurge", what: "Cloud CDN invalidation" } } },
  { title: "Change a firewall rule", jobs: { Cloudflare: { job: "waf", what: "WAF custom rule" }, Bunny: { job: "bunnyshieldrule", what: "Shield custom rule" }, Google: { job: "googlearmor", what: "Cloud Armor" } } },
  { title: "Deploy edge code", jobs: { Cloudflare: { job: "worker", what: "Workers" }, Bunny: { job: "bunnyedgescript", what: "Edge Scripting" } } },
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
