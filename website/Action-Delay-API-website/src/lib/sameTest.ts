// The performance tests a test can be read next to: the same thing at other providers, or its own other plans, sizes or
// regions. The groups are the performance page's (compare/experimentComparisons.ts).

import { SITES } from '../data/sites';
import { EXPERIMENT_COMPARISONS } from './compare/experimentComparisons';
import { experiment, sharedProbes } from './compare/experiments';
import { compactLabels } from './compare/presentation';
import { graphql, timeArgs } from './graphql';
import { cached, utcMidnight } from './history';
import { middle } from './middle';
import { ownPerfTest } from './provider';

const DAY = 24 * 60 * 60 * 1000;

export interface SameTest {
  title: string;
  /** Whether the group is the same test at several providers. */
  providers: boolean;
  /** The group on the performance page, over time. */
  compare: string;
  /** Quickest first. */
  results: { job: string; name: string; href: string; ms: number }[];
}
interface Point { jobName: string; medianResponseLatency: number | null }

/** The group a test's page shows. Those named "featured" mix different kinds of work, so they don't count. */
export function groupOf(job: string) {
  const groups = EXPERIMENT_COMPARISONS.filter((c) => c.sources.includes(job) && !c.id.startsWith('featured-'));
  return groups.find((c) => c.breakdown === 'Providers') ?? groups[0];
}

export async function sameTest(job: string): Promise<SameTest | null> {
  const group = groupOf(job);
  if (!group) return null;
  const to = utcMidnight();
  const times = await cached<Record<string, number>>(`same-test/${group.id}/${to}`, async () => {
    // From the locations that all of them are tested from, or each from its own when the group compares regions.
    const at = (jobs: string[], probes: string[] | null | undefined) =>
      `perfLocations(${timeArgs(to - 7 * DAY, to - 1000)}, maxPoints:7, jobName:${JSON.stringify(jobs)}${probes?.length ? `, locationName:${JSON.stringify(probes.map((p) => p.toUpperCase()))}` : ''}) { points { time jobName medianResponseLatency } }`;
    const reads = group.regional ? group.sources.map((s) => at([s], experiment(s)?.probes)) : [at(group.sources, sharedProbes(group.sources))];
    const data = await graphql<Record<string, { points: Point[] }>>(`{ ${reads.map((read, i) => `s${i}: ${read}`).join(' ')} }`);
    const days = new Map<string, number[]>();
    for (const p of Object.values(data).flatMap((d) => d.points)) {
      if (p.medianResponseLatency != null) days.set(p.jobName, [...(days.get(p.jobName) ?? []), p.medianResponseLatency]);
    }
    return days.size ? Object.fromEntries([...days].map(([name, values]) => [name, middle(values)])) : null;
  }, 1800);
  const measured = group.sources.filter((s) => times?.[s] != null);
  if (!times || measured.length < 2 || !measured.includes(job)) return null;
  const names = compactLabels(measured.map((s) => ({ label: s, sourceId: s, experiment: experiment(s) ?? undefined })));
  return {
    title: group.label, providers: group.breakdown === 'Providers', compare: `${ownPerfTest('cloudflare-') ? '' : SITES[0].url}/perf/?view=${group.id}`,
    results: measured.map((s, i) => ({ job: s, name: names[i], href: `${ownPerfTest(s) ? '' : SITES[0].url}/perf/${s}/`, ms: times[s] })).sort((a, b) => a.ms - b.ms),
  };
}
