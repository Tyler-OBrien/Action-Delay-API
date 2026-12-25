import ts from 'typescript';
import { readFile } from 'node:fs/promises';
export async function resolve(specifier, context, nextResolve) {
  if (specifier === 'cloudflare:workers') return nextResolve(new URL('../src/lib/bunnyEnv.ts', import.meta.url).href, context);
  try { return await nextResolve(specifier, context); } catch (error) {
    if (specifier.startsWith('.')) return nextResolve(specifier + '.ts', context);
    throw error;
  }
}
export async function load(url, context, nextLoad) {
  if (url.endsWith('.ts')) return { format: 'module', shortCircuit: true, source: ts.transpileModule(await readFile(new URL(url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText };
  return nextLoad(url, context);
}
