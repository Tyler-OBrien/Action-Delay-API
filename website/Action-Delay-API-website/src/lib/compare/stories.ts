import type { Preset } from './presets';
export const STORIES = [
  { id: 'delivery', topic: 'assets', title: 'Cached files', question: 'How fast does each CDN answer with a small cached file?', presets: ['perf-static-cdns'] },
  { id: 'applications', topic: 'applications', title: 'Hosted applications', question: 'How fast do containers, functions and Workers answer?', presets: ['featured-hosted-applications'] },
  { id: 'storage', topic: 'storage', title: 'Object storage', question: 'How long does a small upload or download take?', presets: [
    'perf-variant-object-storage-download-enam-10kb', 'perf-variant-object-storage-upload-enam-10kb',
    'perf-object-storage-download-iad-10kb', 'perf-object-storage-upload-iad-10kb',
    'perf-variant-object-storage-download-wnam-10kb', 'perf-variant-object-storage-upload-wnam-10kb',
    'perf-variant-object-storage-download-eeur-10kb', 'perf-variant-object-storage-upload-eeur-10kb',
  ] },
  { id: 'databases', topic: 'sql', title: 'Databases', question: 'How long does a small query take?', presets: ['perf-databases-enam', 'perf-database-worker', 'perf-database-upload-worker-10kb', 'perf-nosql', 'perf-database-global'] },
  { id: 'websockets', topic: 'websockets', title: 'WebSocket drops', question: 'How often do connections drop, and after how long?', presets: ['ws-stability'] },
  { id: 'ci', topic: 'ci', title: 'CI runners', question: 'How fast are GitHub Actions, Blacksmith and Cloudflare?', presets: ['yabs-ci-runners'] },
];
export function resolveStories(presets: Preset[]) {
  return STORIES.map(s => ({ ...s, options: s.presets.flatMap(id => { const p = presets.find(p => p.id === id); return p ? [p] : []; }) })).filter(s => s.options.length);
}
export function initialPreset(presets: Preset[]) { return resolveStories(presets)[0]?.options[0] ?? presets[0] ?? null; }

export const TOPICS = [
  { id: 'assets', label: 'Static files' }, { id: 'compute', label: 'Edge code' }, { id: 'applications', label: 'Hosted applications' },
  { id: 'caching', label: 'Caching' }, { id: 'storage', label: 'Object storage' }, { id: 'kv', label: 'KV & Durable Objects' },
  { id: 'sql', label: 'Databases' }, { id: 'websockets', label: 'WebSockets' }, { id: 'ci', label: 'CI runners' },
  { id: 'ai', label: 'Workers AI' }, { id: 'propagation', label: 'How long changes take' },
];
export function resolveTopics(presets: Preset[]) {
  return TOPICS.map(topic => ({ ...topic, options: presets.filter(p => p.topic === topic.id) })).filter(t => t.options.length);
}

export function storyIsActive(story: typeof STORIES[number], preset?: Preset) {
  return !!preset && story.presets.includes(preset.id);
}
