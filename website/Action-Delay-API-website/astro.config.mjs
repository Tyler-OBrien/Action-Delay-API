import { defineConfig } from 'astro/config';
import preact from "@astrojs/preact";
import cloudflare from "@astrojs/cloudflare";
import tailwindcss from "@tailwindcss/vite";
// CLOUDFLARE_ENV=google builds the Google Cloud site (delay.gcp.chaika.me) from the same code: see src/lib/provider.ts.
const site = process.env.CLOUDFLARE_ENV === "google" ? "google" : "cloudflare";

// https://astro.build/config
export default defineConfig({
  integrations: [preact({
    compat: true
  }),
],
  prefetch: {
    prefetchAll: true
  },
  vite: {
    define: { __SITE__: JSON.stringify(site) },
    plugins: [tailwindcss()],
    ssr: {
      noExternal: ['plotly.js-basic-dist-min', 'plotly.js-geo-dist-min']
    },
    build: {
      noExternal: ['plotly.js-basic-dist-min', 'plotly.js-geo-dist-min']
    }
  },
  output: "server",
  adapter: cloudflare(process.env.ADP_LOCAL_BUILD === "1"
    ? { remoteBindings: false, inspectorPort: false, prerenderEnvironment: "node" }
    : {})
});
