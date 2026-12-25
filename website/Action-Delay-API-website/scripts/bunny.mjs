// The Bunny site's last two steps, after `astro build` has written dist-bunny.
//   bundle: Bunny Edge Scripting takes one file, so the server is bundled into dist-bunny/index.mjs
//   deploy: files to the storage zone first, then the script, so a new page never asks for a file that isn't there yet.
//           Old files stay, for pages that are still open. Needs the bunny CLI, signed in (`bunny login`).
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { build } from 'esbuild';

const SCRIPT = '24523', STORAGE_ZONE = '1031552'; // both called action-delay-api-astro-ssr or astro-action-delay-api
const OUT = 'dist-bunny', BUNDLE = `${OUT}/index.mjs`, FILES = `${OUT}/client`;

async function bundle() {
  await build({
    entryPoints: [`${OUT}/server/entry.mjs`], outfile: BUNDLE, bundle: true, format: 'esm', platform: 'neutral',
    external: ['node:*', '@opentelemetry/api'], logLevel: 'warning',
  });
  const code = readFileSync(BUNDLE, 'utf8');
  // Either of these makes the module fail to load, and Bunny then answers every page with an empty 400
  for (const bad of ['node:child_process', 'cloudflare:']) if (new RegExp(`(from|import)\\s*\\(?["']${bad}`).test(code)) throw new Error(`${BUNDLE} imports ${bad}`);
  if (!code.includes('.v1.serve(')) throw new Error('the adapter patch is missing: nothing would answer');
  console.log(`${BUNDLE}: ${(code.length / 1e6).toFixed(2)} MB`);
}

async function deploy() {
  const zone = JSON.parse(execFileSync('bunny', ['api', 'GET', `/storagezone/${STORAGE_ZONE}`], { encoding: 'utf8' }));
  const files = readdirSync(FILES, { recursive: true }).map((name) => join(FILES, name)).filter((path) => statSync(path).isFile());
  const queue = [...files];
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let path; (path = queue.pop()); ) {
      const response = await fetch(`https://${zone.StorageHostname}/${zone.Name}/${relative(FILES, path)}`, {
        method: 'PUT', body: readFileSync(path), headers: { AccessKey: zone.Password, 'content-type': 'application/octet-stream' },
      });
      if (!response.ok) throw new Error(`${relative(FILES, path)}: HTTP ${response.status}`);
    }
  }));
  console.log(`${files.length} files uploaded`);
  execFileSync('bunny', ['scripts', 'deploy', BUNDLE, SCRIPT], { stdio: 'inherit' });
}

const steps = { bundle, deploy };
if (!steps[process.argv[2]]) throw new Error('usage: node scripts/bunny.mjs bundle|deploy');
await steps[process.argv[2]]();
