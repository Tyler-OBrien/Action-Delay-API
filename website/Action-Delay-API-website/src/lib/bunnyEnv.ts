// Stands in for "cloudflare:workers" in the Bunny build (see astro.config.mjs). Its values are wrangler.toml's [vars];
// there is no Workers AI, and the pages that use it are only on the main site.
export const env = { ADP_GRAPHQL_URL: "https://delay.cloudflare.chaika.me/api/internal/graphql" };
