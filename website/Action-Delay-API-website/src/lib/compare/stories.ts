import { experiment } from './experiments';
import type { Preset } from './presets';
/** The cards. A card's menu has every ready-made comparison of its `topics`, `presets` first, so a new comparison is in it by itself. */
export const STORIES = [
  { id: 'delivery', topics: ['assets', 'caching'], title: 'Cached files', question: 'How fast does each CDN answer with a small cached file?', presets: ['perf-static-cdns'] },
  { id: 'applications', topics: ['applications', 'compute'], title: 'Hosted applications', question: 'How fast do containers, functions and edge code answer?', presets: ['featured-hosted-applications', 'perf-us-applications'] },
  { id: 'storage', topics: ['storage'], title: 'Object storage', question: 'How long does a small upload or download take?', presets: [
    'perf-variant-object-storage-download-enam-10kb', 'perf-variant-object-storage-upload-enam-10kb',
    'perf-variant-object-storage-download-wnam-10kb', 'perf-variant-object-storage-upload-wnam-10kb',
    'perf-variant-object-storage-download-eeur-10kb', 'perf-variant-object-storage-upload-eeur-10kb',
  ] },
  { id: 'databases', topics: ['sql', 'kv'], title: 'Databases and KV', question: 'How long does a small query, read or write take?', presets: ['perf-databases-enam', 'perf-database-worker', 'perf-database-upload-worker-10kb', 'perf-nosql', 'perf-database-global'] },
  { id: 'websockets', topics: ['websockets'], title: 'WebSocket drops', question: 'How often do connections drop, and after how long?', presets: ['ws-stability', 'ws-reliability'] },
  { id: 'ci', topics: ['ci'], title: 'CI runners', question: 'How fast are GitHub Actions, Blacksmith and Cloudflare?', presets: ['yabs-ci-runners'] },
];
export function resolveStories(presets: Preset[]) {
  return STORIES.map(s => {
    const first = s.presets.flatMap(id => presets.find(p => p.id === id) ?? []);
    // Where two share an id (cache-r2), the first is the one an address opens.
    const others = presets.filter((p, i) => s.topics.includes(p.topic) && !s.presets.includes(p.id) && presets.findIndex(q => q.id === p.id) === i);
    return { ...s, options: [...first, ...others] };
  }).filter(s => s.options.length);
}
/** The menu's two parts. One part without a name when they'd all be in the same one. */
export function menuParts(options: Preset[]): { label: string; options: Preset[] }[] {
  const providers = (p: Preset) => new Set(p.spec.series.flatMap(s => s.filters?.jobName ?? []).map(id => experiment(id)?.provider)).size;
  const between = options.filter(p => providers(p) > 1), within = options.filter(p => providers(p) === 1);
  if (!between.length || !within.length) return [{ label: '', options }];
  return [{ label: 'Between providers', options: between }, { label: 'Within one provider', options: within }];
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

export function storyIsActive(story: Pick<typeof STORIES[number], 'topics' | 'presets'>, preset?: Preset) {
  return !!preset && (story.presets.includes(preset.id) || story.topics.includes(preset.topic));
}
