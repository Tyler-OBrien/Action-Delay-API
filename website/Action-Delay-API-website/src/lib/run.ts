// One run of a propagation job, location by location, for the replay on job pages.

import { graphql, timeArgs } from "./graphql";
import { cityOf, knownPlaces } from "./placesServer";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export interface RunPlace {
  id: string;
  city: string;
  lat: number;
  lon: number;
  /** When the change was seen there, in ms after it was made. Null when it never was. */
  ms: number | null;
}
export interface Run {
  job: string;
  time: string;
  /** Where the change was made. Null when that location isn't known any more. */
  start: Omit<RunPlace, "ms"> | null;
  places: RunPlace[];
  /** When the slowest run of the last day started. */
  slowest: string | null;
}

/** The location next to the server that makes the changes: Bunny's are made in Amsterdam, everyone else's in Portland. */
export const startOf = (job: string) => (job.startsWith("bunny") ? "AMS" : "PDX");

/** `at` is the minute the run started, or null for the newest finished one. `job` must be a known propagation job. */
export async function loadRun(job: string, at: number | null, now = Date.now()): Promise<Run | null> {
  const [recent, known] = await Promise.all([
    graphql<{ x: { points: { time: string; medianRunLength: number }[] } }>(
      `{ x: workersDelayRuns(${timeArgs(now - DAY, now)}, maxPoints:1440, jobName:["${job}"], runStatus:["Deployed"]) { points { time medianRunLength } } }`),
    knownPlaces(),
  ]);
  const runs = recent.x.points;
  const start = at ?? (runs.length ? Date.parse(runs[runs.length - 1].time) : null);
  if (start === null) return null;
  // Each job starts at most one run a minute, so one minute of probes is one run.
  const { x } = await graphql<{ x: { points: { time: string; locationName: string; runStatus: string; medianRunLength: number }[] } }>(
    `{ x: workersDelayProbes(${timeArgs(start, start + MINUTE - 1000)}, maxPoints:1, jobName:["${job}"]) { points { time locationName runStatus medianRunLength } } }`);
  const placed = (id: string) => {
    const l = known.get(id);
    return l ? { id, city: cityOf(l.friendlyLocationName) || id, lat: l.locationLatitude, lon: l.locationLongitude } : null;
  };
  const seen = x.points.flatMap((p) => {
    const place = placed(p.locationName);
    return place ? [{ ...place, ms: p.runStatus === "Deployed" ? p.medianRunLength : null }] : [];
  });
  if (!seen.length) return null;
  return {
    job,
    time: new Date(start).toISOString(),
    start: placed(startOf(job)),
    places: seen.sort((a, b) => (a.ms ?? Infinity) - (b.ms ?? Infinity)),
    slowest: runs.length ? runs.reduce((a, b) => (b.medianRunLength > a.medianRunLength ? b : a)).time : null,
  };
}
