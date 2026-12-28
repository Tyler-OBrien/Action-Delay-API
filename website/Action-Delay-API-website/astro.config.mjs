import { defineConfig } from 'astro/config';
import preact from "@astrojs/preact";
import cloudflare from "@astrojs/cloudflare";
import deno from "@deno/astro-adapter";
import tailwindcss from "@tailwindcss/vite";
// CLOUDFLARE_ENV builds another provider's site from the same code: google (delay.gcp.chaika.me), aws
// (delay.aws.chaika.me), azure (delay.azure.chaika.me), vercel (delay.vercel.chaika.me), fastly (delay.fastly.chaika.me) or bunny (delay.bunny.chaika.me). See src/lib/provider.ts.
const site = ["google", "aws", "azure", "vercel", "fastly", "bunny"].includes(process.env.CLOUDFLARE_ENV) ? process.env.CLOUDFLARE_ENV : "cloudflare";

// https://astro.build/config
// Bunny's site runs on Bunny Edge Scripting (Deno) and is built into dist-bunny; scripts/bunny.mjs bundles and deploys it.
// That runtime has no node:child_process, which Astro's default image service (sharp) needs: every page would answer 400.
const bunny = {
  outDir: "./dist-bunny",
  adapter: deno(),
  image: { service: { entrypoint: "astro/assets/services/noop" } },
};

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
    ...(site === "bunny" ? { resolve: { alias: { "cloudflare:workers": new URL("./src/lib/bunnyEnv.ts", import.meta.url).pathname } } } : {}),
    ssr: {
      noExternal: ['plotly.js-basic-dist-min', 'plotly.js-geo-dist-min']
    },
    build: {
      noExternal: ['plotly.js-basic-dist-min', 'plotly.js-geo-dist-min']
    }
  },
  output: "server",
  ...(site === "bunny" ? bunny : { adapter: cloudflare(process.env.ADP_LOCAL_BUILD === "1"
    ? { remoteBindings: false, inspectorPort: false, prerenderEnvironment: "node" }
    : {}) })
});
