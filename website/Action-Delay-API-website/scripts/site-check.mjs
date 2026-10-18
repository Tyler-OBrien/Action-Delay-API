import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import ts from 'typescript';
import { formatDuration, durationParts, rawDuration, statusDuration } from '../src/lib/duration.ts';
const require = createRequire(import.meta.url);
const tools = createRequire(path.join(process.env.COMPARE_TEST_TOOLS ?? process.cwd(), 'package.json'));
const { transform } = await import(createRequire(require.resolve('astro/package.json')).resolve('@astrojs/compiler'));
const { build } = tools('esbuild');
const { JSDOM } = tools('jsdom');
const read = name => readFile(name, 'utf8');
async function templates(dir) {
 for (const entry of await readdir(dir, {withFileTypes:true})) {
  const file = path.join(dir, entry.name);
  if (entry.isDirectory()) await templates(file);
  else if (file.endsWith('.astro')) {
   const source = await read(file);
   const result = await transform(source, {filename:file});
   assert.deepEqual(result.diagnostics.filter(d => d.severity === 1), [], file);
   if (file.startsWith('src/pages/') && source.includes('<BaseLayout')) {
    assert.equal((source.match(/<main\b/g) ?? []).length, 1, `${file}: one main landmark`);
    assert(source.includes('id="main-content"'), `${file}: skip destination`);
   }
  }
 }
}
await templates('src');
for (const [value, expected] of [[0,'0 ms'],[999,'999 ms'],[1000,'1.00 s'],[60000,'1.00 min'],[3600000,'1.00 h'],[null,'—'],[NaN,'—'],[Infinity,'—']]) {
 assert.equal(formatDuration(value), expected);
 assert.equal(durationParts(value).filter(Boolean).join(' '), expected);
}
assert.equal(rawDuration(1610), '1,610 ms');
assert.equal(statusDuration('cron', 61000), '1.00 s');
assert.equal(statusDuration('worker', 61000), '1.02 min');
assert.equal(statusDuration('cron', 0), '0 ms');
const head = await read('src/components/MainHead.astro');
const headScript = head.match(/<script is:inline>([\s\S]*?)<\/script>/)[1];
for (const theme of ['light','dark']) {
 const dom = new JSDOM('', {url:'https://site.test',runScripts:'dangerously'});
 dom.window.matchMedia = () => ({matches:theme==='dark'});
 dom.window.eval(headScript);
 assert.equal(dom.window.document.documentElement.classList.contains('theme-dark'),theme==='dark');
 assert.equal(dom.window.document.documentElement.classList.contains('dark'),theme==='dark');
 dom.window.close();
}
const nav = await read('src/components/Nav.astro');
const navScript = nav.match(/<script>([\s\S]*?)<\/script>/)[1];
const dom = new JSDOM('<menu-button><template><button aria-expanded="false">Menu</button></template></menu-button><div id="menu-content"></div>', {runScripts:'dangerously'});
dom.window.matchMedia=()=>({matches:false,addEventListener(){}});
dom.window.eval(ts.transpileModule(navScript,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText);
const button = dom.window.document.querySelector('button');
button.click();assert.equal(button.getAttribute('aria-expanded'),'true');
dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape'}));
assert.equal(button.getAttribute('aria-expanded'),'false');assert.equal(dom.window.document.activeElement,button);
dom.window.close();
const shellScript=(await read('src/layouts/BaseLayout.astro')).match(/<script>([\s\S]*?)<\/script>/)[1];
const lazyDom=new JSDOM('<details><summary>Map</summary><iframe id="jobmapiframe" data-src="https://map.test/"></iframe></details>',{url:'https://site.test',runScripts:'dangerously'});
lazyDom.window.eval(ts.transpileModule(shellScript,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText);
const frame=lazyDom.window.document.querySelector('iframe');assert.equal(frame.getAttribute('src'),null);
const details=lazyDom.window.document.querySelector('details');details.open=true;details.dispatchEvent(new lazyDom.window.Event('toggle'));
assert.equal(frame.src,'https://map.test/');assert.equal(frame.dataset.src,undefined);lazyDom.window.close();
const status = await read('src/pages/status.astro');assert(status.includes('Astro.url.search'));assert(status.includes('301'));
for (const folder of ['job','perf','ai']) {
 const source=await read(`src/pages/${folder}/[...internalJobName].astro`);
 assert(!source.includes('class="back-link"') || !source.includes('display: none;'));
 assert(source.includes('<ErrorGraphLazy detailsId="error-history"'));
 assert(!source.includes('id="region-breakdown" class="surface p-4" open'));
 if (folder!=='ai') {assert(source.includes('id="jobmapiframe"'));assert(source.includes('data-src='));}
}
assert(!(await read('src/pages/perf/[...internalJobName].astro')).includes('MedianRunLength'));
const entry=`import {h,render} from 'preact';
import SmartGraph from './src/components/graph/SmartGraph.js';
import RegionGraph from './src/components/graph/RegionGraph.js';
import LocationGraph from './src/components/graph/LocationGraph.js';
import SuccessRateGraph from './src/components/graph/SuccessRateGraph.js';
import ErrorGraph from './src/components/graph/ErrorGraph.js';
import RouteGraph from './src/components/graph/RouteGraph.jsx';
import ColoTimelineChart from './src/components/graph/ColoTimelineChart.js';
const components={SmartGraph,RegionGraph,LocationGraph,SuccessRateGraph,ErrorGraph,RouteGraph,ColoTimelineChart};
window.mount=(name,props)=>render(h(components[name],props),document.getElementById('root'));`;
const built=await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'jsx'},bundle:true,write:false,platform:'browser',jsx:'automatic',jsxImportSource:'preact',alias:{react:'preact/compat'},loader:{'.js':'jsx'},plugins:[{name:'plotly',setup(b){b.onResolve({filter:/^plotly\.js-basic-dist-min$/},()=>({path:'plotly',namespace:'fixture'}));b.onLoad({filter:/.*/,namespace:'fixture'},()=>({contents:`export function newPlot(node,traces,layout){node._fullLayout=layout;node.on=()=>{};window.traces=traces;return Promise.resolve();} export function purge(node){delete node._fullLayout;} export function relayout(){} export const Plots={resize(){}}; export default {newPlot,purge,relayout,Plots};`,loader:'js'}));}}]});
const wait=()=>new Promise(r=>setTimeout(r,100));
for (const component of ['SmartGraph','RegionGraph','LocationGraph','SuccessRateGraph','ErrorGraph','RouteGraph','ColoTimelineChart']) {
 const pending=[];const errors=[];
 const d=new JSDOM('<div id="root"></div>',{url:'https://site.test',runScripts:'dangerously',pretendToBeVisual:true});
 d.window.ResizeObserver=class {observe(){}disconnect(){}};
 d.window.fetch=(url)=>new Promise(resolve=>pending.push({url,resolve}));
 d.window.console.error=()=>{};
 d.window.addEventListener('error',e=>errors.push(e.message));
 d.window.eval(built.outputFiles[0].text);
 d.window.mount(component,{endpoint:'test',jobName:'test',label:'Test',regionName:'NA',timeRange:86400000,locationName:'iad'});
 await wait();assert(d.window.document.body.textContent.includes('Loading chart'),component);
 assert(pending.length>0,component);
 while(pending.length)pending.shift().resolve({ok:false,status:503});
 await wait();assert(d.window.document.body.textContent.includes('Chart unavailable'),component);
 assert(!d.window.document.body.textContent.includes('No readings'),component);
 const range=d.window.document.querySelector('select[aria-label="Time range"]');
 if(range){range.value='21600000';range.dispatchEvent(new d.window.Event('change',{bubbles:true}));}
 else d.window.mount(component,{endpoint:'retry',label:'Test',regionName:'NA',timeRange:21600000});
 await wait();
 // Location discovery failures need a new job to retry discovery.
 if(component==='LocationGraph') {d.window.mount(component,{jobName:'retry',label:'Test',regionName:'NA',timeRange:86400000,locationName:'iad'});await wait();}
 while(pending.length)pending.shift().resolve({ok:true,json:async()=>({data:component==='LocationGraph'?[]:{points:[]}})});
 await wait();assert(d.window.document.body.textContent.includes(component==='ErrorGraph'?'No recorded errors':'No readings'),component);
 assert.deepEqual(errors,[],component);
 d.window.close();
}
// Exercise stale response handling and the HTML legend with populated data.
for (const component of ['SmartGraph','RegionGraph','LocationGraph']) {
 const pending=[];
 const d=new JSDOM('<div id="root"></div>',{url:'https://site.test',runScripts:'dangerously',pretendToBeVisual:true});
 d.window.ResizeObserver=class {observe(){}disconnect(){}};
 d.window.fetch=url=>new Promise(resolve=>pending.push({url,resolve}));
 d.window.eval(built.outputFiles[0].text);
 d.window.mount(component,{endpoint:'test',jobName:'test',label:'Test'});
 await wait();
 if(component==='LocationGraph') {pending.shift().resolve({ok:true,json:async()=>({data:[{locationName:'iad'},{locationName:'ord'}]})});await wait();}
 const previous=pending.splice(0);
 const range=d.window.document.querySelector('select[aria-label="Time range"]');
 range.value='21600000';range.dispatchEvent(new d.window.Event('change',{bubbles:true}));await wait();
 const payload=value=>({ok:true,json:async()=>({data:{points:[{timePeriod:new Date(Date.now()-3600000).toISOString(),avgRunLength:value,medianRunLength:value,medianApiResponseLatency:value}]}})});
 for(const request of pending.splice(0))request.resolve(payload(1610));
 await wait();
 assert(d.window.traces.some(t=>t.y.includes(1610)),component);
 for(const request of previous)request.resolve(payload(99000));
 await wait();
 assert(!d.window.traces.some(t=>t.y.includes(99000)),`${component}: obsolete response ignored`);
 if(component!=='SmartGraph') {
  const toggle=d.window.document.querySelector('.chart-legend button');assert(toggle,component);
  toggle.click();await wait();assert.equal(toggle.getAttribute('aria-pressed'),'false');
  assert.equal(d.window.traces[0].visible,'legendonly');
 }
 d.window.close();
}
console.log('Site checks passed: Astro templates, landmarks, duration/cron semantics, initial theme, menu Escape/focus, lazy panels and legacy chart availability.');
