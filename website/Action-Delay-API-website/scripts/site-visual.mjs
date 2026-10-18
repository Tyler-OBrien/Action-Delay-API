// Run against a locally running build: SITE_VISUAL_URL=http://localhost:4321 pnpm test:site:visual
// Covers actual pages, complementing the deterministic Performance fixture harness.
import {createRequire} from 'node:module';
import {mkdir} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const base=process.env.SITE_VISUAL_URL;
if(!base) throw new Error('Set SITE_VISUAL_URL to the running website build to review.');
const tools=createRequire(path.join(process.env.COMPARE_TEST_TOOLS??process.cwd(),'package.json'));
const {chromium}=tools('playwright');
const output=process.env.SITE_VISUAL_OUTPUT??'/tmp/site-visual';
await mkdir(output,{recursive:true});
const routes=['/','/delay/','/delay/overview/','/ai/','/ai/overview/','/perf/','/routing/','/locations/','/about/','/missing-page-for-review',
 process.env.SITE_DELAY_PATH??'/job/dns',
 process.env.SITE_PERF_PATH??'/perf/cloudflare-worker-uncached-10kb',
 process.env.SITE_AI_PATH??'/ai/@cf/qwen/qwen3.8-27b',
 '/graph/?endpoint=v2%2Fjobs%2Fdns%2Fanalytics&label=DNS&options=MedianRunLength'];
const browser=await chromium.launch({headless:true,...(process.env.COMPARE_BROWSER_PATH?{executablePath:process.env.COMPARE_BROWSER_PATH}:{}),args:['--no-sandbox']});
try {
 for(const width of [375,768,1440])for(const theme of ['light','dark']) {
  const context=await browser.newContext({viewport:{width,height:1000},colorScheme:theme});
  await context.addInitScript(theme=>localStorage.setItem('theme',theme),theme);
  const page=await context.newPage();
  for(const [index,route] of routes.entries()) {
   const errors=[];const onError=e=>errors.push(e.message);page.on('pageerror',onError);
   await page.goto(new URL(route,base).href,{waitUntil:'domcontentloaded'});
   await page.locator('main').waitFor();
   await page.waitForTimeout(1000);
   assert.equal(await page.locator('main').count(),1,route);
   assert(await page.title(),route);
   assert.equal(await page.locator('html').evaluate(el=>el.classList.contains('dark')),theme==='dark',route);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${width}/${route}: overflow`);
   if(!route.startsWith('/graph/')) {
    assert.equal(await page.locator('h1').count(),1,route);
    await page.locator('.skip-link').focus();await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(()=>document.activeElement?.id),'main-content',route);
    if(width<1200) {
     const menu=page.locator('menu-button button');await menu.click();
     assert.equal(await menu.getAttribute('aria-expanded'),'true');
     await page.keyboard.press('Escape');assert.equal(await menu.getAttribute('aria-expanded'),'false');
    }
   }
   const frame=page.locator('#jobmapiframe');
   if(await frame.count()) {
    assert.equal(await frame.first().getAttribute('src'),null);
    await frame.first().evaluate(el=>el.closest('details').open=true);
    await page.waitForFunction(()=>!!document.getElementById('jobmapiframe')?.getAttribute('src'));
    await frame.first().evaluate(el=>el.closest('details').open=false);
   }
   const filter=page.locator('#job-filter, #location-filter');
   if(await filter.count()) {assert(await filter.getAttribute('aria-label'));await filter.fill('no-such-probe-or-job');await filter.fill('');}
   await page.screenshot({path:path.join(output,`${width}-${theme}-${index}.png`),fullPage:true});
   assert.deepEqual(errors,[],route);page.off('pageerror',onError);
  }
  await page.goto(new URL('/status?view=ws-stability',base).href);
  assert.equal(new URL(page.url()).pathname,'/');assert.equal(new URL(page.url()).search,'?view=ws-stability');
  await context.close();
 }
} finally {await browser.close();}
console.log(`Site screenshots and interaction checks passed: ${output}`);
