# Site layout review

Run from the website directory. The DOM/browser harnesses use `esbuild`, `jsdom`, and `playwright` from `COMPARE_TEST_TOOLS` (or local dependencies).

```sh
COMPARE_TEST_TOOLS=/tmp/compare-browser pnpm test:site
pnpm probe:site
pnpm test:compare
COMPARE_TEST_TOOLS=/tmp/compare-browser pnpm test:compare:ui
pnpm build
```

`test:site` compiles every Astro template and checks main landmarks, shared durations (including cron's existing one-minute adjustment), initial dark mode, mobile-menu Escape/focus, deferred map loading, collapsed error/region panels, and legacy chart loading/empty/failure states. Populated chart cases also check obsolete-response rejection and keyboard-operable series buttons.

`probe:site` makes read-only requests to the existing REST analytics endpoints. Empty error history is valid. It does not deploy or change collection settings.

For screenshots and real browser interaction checks, start the website build, then run:

```sh
SITE_VISUAL_URL=http://localhost:4321 \
COMPARE_TEST_TOOLS=/tmp/compare-browser \
COMPARE_BROWSER_PATH='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \
pnpm test:site:visual
```

The browser matrix covers the homepage, lists, overviews, legacy detail pages, Performance, Routing, Locations, About, 404 and standalone charts at 375, 768 and 1440 pixels in both themes. Screenshots go to `/tmp/site-visual`. Representative detail URLs can be overridden with `SITE_DELAY_PATH`, `SITE_PERF_PATH`, and `SITE_AI_PATH`.

Also inspect the screenshots for title wrapping, card density, chart legends, raw-value hover/focus labels and contrast. The script checks overflow, menu focus, search controls, lazy maps and the `/status` redirect. The existing `test:compare:visual` fixture additionally covers Performance's populated, sparse, empty and failed states.

## Verification in the implementation environment

Passed: site template/DOM checks, live REST checks, Performance logic/DOM checks, targeted TypeScript checking, and building the Performance visual fixture.

Not completed: full Cloudflare build and browser screenshots. The sandbox denies the adapter's listener (`listen EPERM 0.0.0.0:9229`) and Chrome exits during launch (`SIGABRT`, `kill EPERM`). These remain checks to run in an environment that permits the local server and browser.
