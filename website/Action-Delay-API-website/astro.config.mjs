import { defineConfig } from 'astro/config';
import preact from "@astrojs/preact";
import cloudflare from "@astrojs/cloudflare";
import tailwindcss from "@tailwindcss/vite";
// CLOUDFLARE_ENV builds another provider's site from the same code: google (delay.gcp.chaika.me) or aws
// (delay.aws.chaika.me). See src/lib/provider.ts.
const site = ["google", "aws"].includes(process.env.CLOUDFLARE_ENV) ? process.env.CLOUDFLARE_ENV : "cloudflare";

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
