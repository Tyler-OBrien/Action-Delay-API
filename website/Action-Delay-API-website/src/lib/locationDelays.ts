// What one probe location measured, against every location together. One request answers both: a week of daily
// medians per job here, and yesterday's medians per job everywhere.

import { PROPAGATION_DELAY_JOBS } from "../data/jobCategories";
import { graphql, timeArgs } from "./graphql";
import { cached, utcMidnight, type DayRow } from "./history";
import { SITE_KEY, STEADY_JOB } from "./provider";

const DAY = 24 * 60 * 60 * 1000;

export interface JobHere { job: string; here: number; everywhere: number | null }
export interface LocationDelays {
  /** The day the job figures are for: yesterday, UTC. */
  day: string;
  jobs: JobHere[];
  /** A week of STEADY_JOB here. */
  steady: DayRow[];
}
interface Point { time: string; jobName: string; medianRunLength: number | null }

export async function locationDelays(location: string): Promise<LocationDelays | null> {
  const to = utcMidnight();
  const yesterday = new Date(to - DAY).toISOString();
  return cached(`location-delays/${SITE_KEY}/${encodeURIComponent(location)}/${to}`, async () => {
    const args = (from: number) => `${timeArgs(from, to)}, jobName:${JSON.stringify([...PROPAGATION_DELAY_JOBS])}`;
    const query = `{ here: workersDelayLocations(${args(to - 7 * DAY)}, maxPoints:7, locationName:[${JSON.stringify(location)}]) { points { time jobName medianRunLength } } `
      + `all: workersDelayLocations(${args(to - DAY)}, maxPoints:1) { points { time jobName medianRunLength } } }`;
    const data = await graphql<{ here: { points: Point[] }; all: { points: Point[] } }>(query);
    const usable = (points: Point[] = []) => points.filter((p) => p.medianRunLength != null && Date.parse(p.time) < to);
    const isYesterday = (p: Point) => Date.parse(p.time) === to - DAY;
    const here = usable(data.here.points);
    const everywhere = new Map(usable(data.all.points).filter(isYesterday).map((p) => [p.jobName, p.medianRunLength!]));
    if (!here.length) return null;
    return {
      day: yesterday,
      jobs: here.filter(isYesterday).map((p) => ({ job: p.jobName, here: p.medianRunLength!, everywhere: everywhere.get(p.jobName) ?? null })),
      steady: here.filter((p) => p.jobName === STEADY_JOB.job)
        .sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
        .map((p) => ({ day: p.time, median: p.medianRunLength!, min: null, max: null })),
    };
  });
}
