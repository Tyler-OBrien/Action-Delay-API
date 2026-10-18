// Real Plotly + project styles, served through browser interception (no local listener).
import {createRequire} from 'node:module';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import path from 'node:path';
import assert from 'node:assert/strict';
import {compareFixture} from './compare-fixture.mjs';
const root=process.cwd(),output=process.env.COMPARE_VISUAL_OUTPUT??'/tmp/performance-visual';
const requireTools=createRequire(path.join(process.env.COMPARE_TEST_TOOLS??root,'package.json'));
const {build}=requireTools('esbuild'),{chromium}=requireTools('playwright');
await mkdir(output,{recursive:true});
const built=await build({stdin:{contents:compareFixture,resolveDir:root,sourcefile:'fixture.jsx',loader:'jsx'},bundle:true,write:false,outfile:path.join(output,'fixture.js'),platform:'browser',jsx:'automatic',jsxImportSource:'preact',alias:{react:'preact/compat'}});
for(const f of built.outputFiles)await writeFile(f.path,f.contents);
const input=path.join(output,'input.css'),css=path.join(output,'styles.css');
await writeFile(input,'@tailwind base;\n@tailwind components;\n@tailwind utilities;\n'+await readFile('src/styles/global.css','utf8'));
execFileSync('pnpm',['exec','tailwindcss','-i',input,'-o',css,'--minify'],{cwd:root,stdio:'pipe'});
const styles=await readFile(css,'utf8')+'\n'+(built.outputFiles.find(f=>f.path.endsWith('.css'))?.text??'');
const script=built.outputFiles.find(f=>f.path.endsWith('.js')).text;
const html=`<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>${styles}</style></head><body><main style="max-width:1280px;margin:auto;padding:16px"><div id="root"></div></main><script>${script.replaceAll('</script','<\\/script')}</script></body></html>`;
await writeFile(path.join(output,'fixture.html'),html);
if(process.argv.includes('--build-only')) {console.log(`Fixture built at ${output}/fixture.html`);process.exit(0);}
const browser=await chromium.launch({headless:true,...(process.env.COMPARE_BROWSER_PATH?{executablePath:process.env.COMPARE_BROWSER_PATH}:{}),args:['--no-sandbox']});
try {
 for(const width of [375,768,1440])for(const theme of ['light','dark']) {
  const context=await browser.newContext({viewport:{width,height:1000},colorScheme:theme});
  await context.route('https://compare.test/**',route=>route.fulfill({contentType:'text/html',body:html}));
  await context.addInitScript(({theme})=>{
   const RealDate=Date;window.Date=class extends RealDate {constructor(...args){super(...(args.length?args:['2026-09-12T12:00:00Z']));}static now(){return new RealDate('2026-09-12T12:00:00Z').getTime();}};
   window.fixtureScenario=new URLSearchParams(location.search).get('fixture');
   document.addEventListener('DOMContentLoaded',()=>{document.documentElement.classList.toggle('dark',theme==='dark');document.documentElement.classList.toggle('theme-dark',theme==='dark');window.dispatchEvent(new Event('themeChange'));});
  },{theme});
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  for(const scenario of ['default','long','empty','failure','loading','websocket','websocket-empty','endings-extra','secondary-failure','ci']) {
   await page.goto('https://compare.test/perf/?fixture='+scenario+(['websocket','websocket-empty','endings-extra','secondary-failure'].includes(scenario)?'&view=ws-stability':scenario==='ci'?'&view=yabs-ci-runners':''));
   await page.locator('#performance-view-title').waitFor();
   await page.waitForTimeout(scenario==='loading'?300:800);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${width}/${theme}/${scenario}: page overflow`);
   if(['default','long','ci'].includes(scenario)) {
    await page.locator('.js-plotly-plot .main-svg').first().waitFor();
    const height=await page.locator('.compare-chart').first().evaluate(n=>n.clientHeight);
    assert.equal(height,width===375?320:480);
    const cards=await page.locator('.compare-summary-card').evaluateAll(nodes=>nodes.map(n=>({top:n.offsetTop,height:n.offsetHeight})));
    for(const row of cards)assert(cards.filter(c=>c.top===row.top).every(c=>c.height===row.height),'Unequal cards');
   }
   await page.screenshot({path:path.join(output,`${width}-${theme}-${scenario}.png`),fullPage:true});
   if(scenario==='default') {
    const tooltip=page.locator('.compare-tooltip-trigger').first();await tooltip.focus();
    const bubble=page.getByRole('tooltip');await bubble.waitFor();
    const bounds=await bubble.boundingBox();assert(bounds.x>=0 && bounds.x+bounds.width<=width);
    await page.screenshot({path:path.join(output,`${width}-${theme}-tooltip.png`)});
    await page.keyboard.press('Escape');await bubble.waitFor({state:'detached'});
    const toggle=page.locator('summary').filter({hasText:'Errors by location'});await toggle.click();
    await page.locator('[aria-label="Location error heatmap"]').waitFor();
    await page.screenshot({path:path.join(output,`${width}-${theme}-expanded.png`),fullPage:true});
   }
   if(scenario==='websocket') {
    await page.locator('button:visible').filter({hasText:'Normal closure'}).first().click();
    await page.locator('#ending-lifetime-detail h4').waitFor();
    await page.screenshot({path:path.join(output,`${width}-${theme}-endings.png`),fullPage:true});
   }
   if(scenario==='loading')await page.locator('.js-plotly-plot .main-svg').first().waitFor();
  }
  assert.deepEqual(errors,[],errors.join('\n'));
  await context.close();
 }
 console.log(`Visual browser checks passed; inspect screenshots in ${output}`);
} finally {await browser.close();}
