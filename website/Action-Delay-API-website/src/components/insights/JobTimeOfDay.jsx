import { useEffect, useState } from 'react';
import { TimeOfDay } from '../overview/parts';
import { INSIGHT_SOURCES, medianOf, queryCompare } from '../../lib/jobInsights';

const HOUR = 60 * 60 * 1000;

/**
 * This job's median by hour of day over the last 7 days. Always 7 days rather than the
 * shared range: a time-of-day pattern needs several days, and hourly buckets cap it at a week.
 */
export default function JobTimeOfDay({ jobName, kind = 'job' }) {
  const source = INSIGHT_SOURCES[kind];
  const [hours, setHours] = useState(null);

  useEffect(() => {
    let alive = true;
    const now = Date.now();
    queryCompare({
      from: new Date(now - 7 * 24 * HOUR).toISOString(), to: new Date(now).toISOString(), maxPoints: 168,
      series: [{ family: source.family, metric: source.metric, op: 'median', filters: { jobName: [jobName] } }],
    })
      .then((series) => {
        if (!alive) return;
        const byHour = Array.from({ length: 24 }, () => []);
        for (const p of series[0]?.points ?? []) byHour[new Date(p.x).getUTCHours()].push(p.y);
        setHours(byHour.map(medianOf));
      })
      .catch(() => { if (alive) setHours([]); });
    return () => { alive = false; };
  }, [jobName, kind]);

  // Hold the strip's height while loading so the sections below don't jump. After that,
  // TimeOfDay renders nothing unless it has at least half the hours.
  if (hours === null) return <section class="surface p-4" style={{ minHeight: '9.5rem' }} aria-busy="true" aria-label="Loading time of day" />;
  return <TimeOfDay hours={hours} title={`${source.noun} by time of day`} />;
}
