# Action Delay API websites

One Astro project (server-rendered, with Preact for the charts) that builds seven sites:

| Site | About | Build | Runs on |
|---|---|---|---|
| [delay.chaika.me](https://delay.chaika.me) | Cloudflare, with Workers AI, routing and comparisons | `pnpm build` | Cloudflare Workers |
| [delay.gcp.chaika.me](https://delay.gcp.chaika.me) | Google Cloud | `pnpm build:google` | Cloudflare Workers |
| [delay.aws.chaika.me](https://delay.aws.chaika.me) | AWS | `pnpm build:aws` | Cloudflare Workers |
| [delay.azure.chaika.me](https://delay.azure.chaika.me) | Azure | `pnpm build:azure` | Cloudflare Workers |
| [delay.vercel.chaika.me](https://delay.vercel.chaika.me) | Vercel | `pnpm build:vercel` | Cloudflare Workers |
| [delay.fastly.chaika.me](https://delay.fastly.chaika.me) | Fastly | `pnpm build:fastly` | Cloudflare Workers |
| [delay.bunny.chaika.me](https://delay.bunny.chaika.me) | Bunny | `pnpm build:bunny` | Bunny Edge Scripting |

`src/lib/provider.ts` decides what differs between them. How the pages, charts and comparisons work is in [CLAUDE.md](CLAUDE.md).

## Develop

```sh
pnpm install
pnpm exec wrangler login   # once: the Workers AI binding needs it, even for local work
pnpm dev                   # http://localhost:4321, the Cloudflare site
```

It reads the live data, so there is nothing else to set up. The data comes from two places in this repo:

- the [REST API](../../Action-Delay-API): status, locations, live updates and most charts,
- [adp-proxy](../../Action-Delay-API-ClickHouse-Proxy)'s GraphQL: comparisons, routing, and times by location. Only the server side
  of the site asks it. To use one on your computer, copy `.env.example` to `.env`.

## Check

`pnpm build` also checks the types. The logic has its own quick checks, which need no network:

```sh
for t in compare overview routing digest sites clouds places markdown; do pnpm test:$t || break; done
```

## Deploy

```sh
pnpm build:google && pnpm exec wrangler deploy   # any of the six on Cloudflare: its build, then deploy
pnpm build:bunny && pnpm deploy:bunny            # Bunny
```

**`wrangler deploy` deploys whichever of the six was built last**, so always build right before it. A change to shared code needs all
seven. Finish with `pnpm build`, so that a later `wrangler deploy` goes to the main site.

**Going back:** `pnpm exec wrangler rollback --name <Worker>`, with the Worker's name from `wrangler.toml`.

## The Bunny site

```sh
npm install -g @bunny.net/cli && bunny login   # once
pnpm build:bunny                               # type check, build, bundle into dist-bunny/
pnpm deploy:bunny                              # upload the files, then publish the script
```

What the build does differently (`astro.config.mjs`, when `CLOUDFLARE_ENV=bunny`):

- It uses the Deno adapter, `@deno/astro-adapter`. `patches/` holds a patch for it: Bunny serves the files, so the adapter
  doesn't, and it starts with `Bunny.v1.serve` instead of `Deno.serve`.
- It uses Astro's no-op image service. The default one (sharp) needs `node:child_process`, which Bunny doesn't have.
- `src/lib/bunnyEnv.ts` stands in for `cloudflare:workers`.
- `scripts/bunny.mjs bundle` then packs the server into one file, `dist-bunny/index.mjs`, because a Bunny script is one file.

`scripts/bunny.mjs deploy` puts `dist-bunny/client/` into storage zone `astro-action-delay-api` (1031552) and then publishes
`dist-bunny/index.mjs` as Edge Script 24523. The files go first, since every build has new file names and a page must never ask
for one that isn't there. Old files are left in place. The storage password is read through the CLI when needed and isn't saved.

**Going back:** `bunny scripts deployments list 24523` shows earlier versions and `bunny scripts deployments publish <release> 24523`
publishes one again. Its files are still in storage.

**Which requests reach the script:** the pull zone `action-delay-api-astro-ssr` has two edge rules for it.

- A path without a dot goes to the script.
- A path with a dot is a file from storage, except `/robots.txt`, `/sitemap*.xml`, `/llms*.txt`, `/.well-known/*` and `/*.md`.
  A new route with a dot in its path has to be added to that rule.
- POST has to stay allowed on the pull zone, for `/mcp` and `/api/compare`.

**When something is wrong:**

- An empty 400 on every page: the script failed to load, usually because of an import Bunny doesn't support. Run
  `deno run -A dist-bunny/index.mjs` to see the error. If it starts listening, loading is fine and the problem is in a request.
- Pages without styles or charts: the files of that build weren't uploaded. Run `pnpm deploy:bunny` again.
- Empty charts on localhost: `api.bunny.chaika.me` only allows browser requests from the site itself.
