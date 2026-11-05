import { useEffect, useState } from 'preact/hooks';
import { NOTABLE_SHARE, regionOf, regionStatus, usualShares } from '../../lib/servedFrom';
import RegionOverview, { share } from './RegionOverview';

const HOUR = 60 * 60 * 1000;
const fmtMs = (ms) => (ms == null ? '—' : ms < 0.05 ? 'none' : `+${ms < 10 ? ms.toFixed(1) : Math.round(ms)} ms`);

/**
 * The range views' answer first, in the same shape as Live (RegionOverview): North America and
 * Europe judged against each location's previous days (`summary.baseline`), with bars over the
 * range from /api/routing-timeline, then one line of whole-fleet numbers.
 */
export default function RangeOverview({ summary, range, planKey, label, onSelect, when }) {
  const [timeline, setTimeline] = useState(null);
  // The page's range rather than summary.from/to, so the bars load alongside the summary.
  const { from, to } = range;

  useEffect(() => {
    let alive = true;
    setTimeline(null);
    fetch(`/api/routing-timeline?from=${from}&to=${to}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((body) => { if (alive) setTimeline(body?.plans ? body : { plans: {} }); })
      .catch(() => { if (alive) setTimeline({ plans: {} }); });
    return () => { alive = false; };
  }, [from, to]);

  let model = null;
  if (summary?.plans) {
    const continents = summary.locationContinents ?? {};
    const now = usualShares(summary.plans, continents);
    const status = (key, code) => regionStatus(
      Object.fromEntries(Object.entries(now[key] ?? {}).map(([loc, u]) => [loc, {
        cross: u.cross,
        baselineCross: summary.baseline ? summary.baseline[key]?.[loc]?.cross ?? null : null,
      }])),
      continents, code);
    const timeLabel = (iso) => new Date(iso).toLocaleString(undefined, to - from > 36 * HOUR
      ? { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }
      : { hour: '2-digit', minute: '2-digit' });
    model = {
      plans: Object.keys(summary.plans),
      status,
      // The other-continent cities that took a notable share of some location in the region.
      dests: (code) => {
        const totals = {};
        for (const [loc, shares] of Object.entries(summary.plans[planKey] ?? {})) {
          const home = continents[loc];
          if (regionOf(home) !== code) continue;
          for (const s of shares) if (s.iata !== '?' && s.continent && s.continent !== home && s.share >= NOTABLE_SHARE) totals[s.iata] = (totals[s.iata] ?? 0) + s.share;
        }
        return Object.entries(totals).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([iata]) => iata);
      },
      strip: (code) => {
        if (!timeline) return null;
        const t = timeline.plans[planKey];
        return t ? { cells: t.byRegion[code], labels: t.times.map(timeLabel) } : { cells: [], labels: [] };
      },
    };
  }

  const stats = new Map((summary?.stats ?? []).map((s) => [s.plan, s]));
  const s = stats.get(planKey);
  const compareTo = ['enterprise', 'spectrum'].filter((k) => k !== planKey && stats.has(k));
  return (
    <RegionOverview model={model} planKey={planKey} label={label} onSelect={onSelect} when={when}>
      <p class="m-0 min-h-5">
        {s && (
          <>
            All locations: {share(s.crossShare)} to another continent, {fmtMs(s.avgAddedMs)} added latency on average
            {compareTo.map((k) => <span key={k}> · {k === 'enterprise' ? 'Enterprise' : 'Spectrum'} {share(stats.get(k).crossShare)}</span>)}
          </>
        )}
      </p>
    </RegionOverview>
  );
}
