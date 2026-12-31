// The p90 next to each typical value: how long 9 out of 10 readings took at most. It can't come from the chart's points,
// because each of those is already a median. So the same comparison is asked for once more in about a week's worth of wide
// points (days, over a week), where even a test that runs every half hour has enough readings, and the middle one is shown.
import { findFamily, findMetric } from './catalog';
import { quantile } from './facts';
import { runCompare } from './gql';
import type { CompareSpec } from './spec';

/** Null where a p90 would say nothing: scores, counts, and anything where more is better. WebSocket pings have their own "Ping (p90)" to choose. */
export function p90Spec(spec: CompareSpec): CompareSpec | null {
  const fits = spec.series.every((s) => {
    const family = findFamily(s.family), metric = family && findMetric(family, s.metric);
    return s.op === 'median' && s.family !== 'websocketMonitoringMinute' && metric?.unit === 'ms' && metric.direction === 'lower' && metric.fields.p90;
  });
  return fits ? { ...spec, maxPoints: 8, series: spec.series.map((s) => ({ ...s, op: 'p90' as const })) } : null;
}

/** By the key of the series it belongs to. Empty when it fails: the comparison is worth showing without it. */
export async function runP90(spec: CompareSpec, endpoint: string, fetchImpl: typeof fetch = fetch): Promise<Map<string, number>> {
  const wide = p90Spec(spec);
  if (!wide) return new Map();
  try {
    const { series } = await runCompare(wide, endpoint, fetchImpl);
    return new Map(series.flatMap((s) => {
      const value = quantile(s.points.map((p) => p.y), 0.5);
      return value === null ? [] : [[s.key, value] as const];
    }));
  } catch (err) {
    console.error('compare: no p90', err instanceof Error ? err.message : String(err));
    return new Map();
  }
}
