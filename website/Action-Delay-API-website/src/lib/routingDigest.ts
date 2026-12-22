// The facts behind /routing-digest: what /routing shows right now and over the last 24 hours,
// reduced to a small object of rounded numbers and names. The model that writes the summary is
// given this object and nothing else, so every figure it can quote was computed here.

import {
  LIVE_BASELINE_DAYS, LIVE_RECENT_MINUTES, ROUTING_PLANS, groupReroutes, judgeRerouteRows, regionStatus, rerouteRows, usualShares,
  type LivePlan, type LiveSnapshot, type PlacedShare, type PlanContinentStats, type AbroadShare,
} from './servedFrom';

const CONTINENT_NAMES: Record<string, string> = { NA: 'North America', EU: 'Europe', AS: 'Asia', OC: 'Oceania', SA: 'South America', AF: 'Africa', ME: 'Middle East' };
const REGIONS = [['NA', 'northAmerica'], ['EU', 'europe'], ['other', 'elsewhere']] as const;
/** Rows listed per plan; the counts beside them stay complete. */
const MAX_ROWS = 6;

type Names = Record<string, string>;
type Continents = Record<string, string | null | undefined>;

/** /api/routing-live's answer. */
export interface LivePayload extends LiveSnapshot {
  plans: Record<string, LivePlan & { locations: Record<string, LivePlan['locations'][string] & { usual?: boolean; baselineCross?: number | null }> }>;
  locationContinents: Continents;
  locationNames: Names;
}
/** /api/routing-summary's answer. */
export interface SummaryPayload {
  plans: Record<string, Record<string, PlacedShare[]>> | null;
  stats?: PlanContinentStats[];
  baseline?: Record<string, Record<string, AbroadShare>> | null;
  baselineDays?: number;
  locationContinents?: Continents;
  locationNames?: Names;
}

const percent = (share: number) => Math.round(share * 100);
const utc = (iso: string | number) => `${new Date(iso).toISOString().slice(11, 16)} UTC`;
const place = (names: Names, loc: string) => (names[loc] && names[loc] !== loc ? `${names[loc]} (${loc})` : loc);
const city = (s: { iata: string; name?: string | null }) => (s.name ? `${s.name} (${s.iata})` : s.iata);
const continent = (code: string | null | undefined) => (code ? CONTINENT_NAMES[code] ?? code : undefined);

export function routingDigest(live: LivePayload, summary: SummaryPayload | null, now = Date.now()) {
  const names = live.locationNames ?? {};
  const continents = live.locationContinents ?? {};

  const rightNow = ROUTING_PLANS.filter((p) => live.plans?.[p.key]).map((p) => {
    const plan = live.plans[p.key];
    const entries = Object.entries(plan.locations).filter(([, l]) => l.rerouted).map(([loc, l]) => ({
      location: loc, l, continent: continents[loc], off: l.off, cross: l.cross, extraMs: l.movedTo?.extraMs ?? null,
      since: l.since, sinceStart: l.sinceStart, usual: !!l.usual, excess: l.cross - (l.baselineCross ?? 0),
    }));
    const groups = groupReroutes(entries);
    const unusual = groups.sections.flatMap((s) => s.rows);
    const describe = (e: (typeof entries)[number]) => ({
      location: place(names, e.location),
      locationContinent: continent(e.continent),
      percentAbroad: percent(e.cross),
      usualPercentAbroad: e.l.baselineCross != null ? percent(e.l.baselineCross) : undefined,
      servedFrom: e.l.movedTo ? city(e.l.movedTo as PlacedShare & { name?: string }) : undefined,
      servedFromContinent: continent(e.l.movedTo?.continent),
      addedMs: e.extraMs != null && e.extraMs >= 1 ? e.extraMs : undefined,
      // No current streak: abroad over the last minutes but not in the newest one.
      duration: e.sinceStart ? 'at least 15 minutes' : e.since ? `since ${utc(e.since)}` : 'easing off',
    });
    return {
      plan: p.label,
      locationsMeasured: plan.recent.locations,
      regions: Object.fromEntries(REGIONS.map(([code, key]) => {
        const st = regionStatus(plan.locations, continents, code);
        return [key, { locations: st.count, percentAbroad: percent(st.now), usualPercentAbroad: st.usual != null ? percent(st.usual) : undefined, verdict: st.verdict }];
      })),
      unusualCount: unusual.length,
      unusual: unusual.slice(0, MAX_ROWS).map(describe),
      abroadAsUsualCount: groups.usual.length,
      abroadAsUsual: groups.usual.slice(0, MAX_ROWS).map((e) => `${place(names, e.location)} to ${e.l.movedTo ? city(e.l.movedTo as PlacedShare & { name?: string }) : 'another continent'}`),
      probesFailing: Object.entries(plan.noColo ?? {}).sort((a, b) => b[1] - a[1]).slice(0, MAX_ROWS)
        .map(([loc, share]) => ({ location: place(names, loc), percentOfProbes: percent(share) })),
    };
  });

  const sNames = summary?.locationNames ?? names;
  const sContinents = summary?.locationContinents ?? continents;
  const stats = new Map((summary?.stats ?? []).map((s) => [s.plan, s]));
  const allNow = summary?.plans ? usualShares(summary.plans, sContinents) : {};
  const last24Hours = !summary?.plans ? null : ROUTING_PLANS.filter((p) => summary.plans![p.key]).map((p) => {
    const rows = rerouteRows(p.key, summary.plans!, Object.keys(summary.plans![p.key]), sContinents);
    const judged = judgeRerouteRows(rows, allNow[p.key] ?? {}, summary.baseline?.[p.key], sContinents);
    const unusual = judged.sections.flatMap((s) => s.rows);
    const st = stats.get(p.key);
    return {
      plan: p.label,
      percentAbroad: st ? percent(st.crossShare) : undefined,
      averageAddedMs: st?.avgAddedMs != null ? Math.round(st.avgAddedMs) : undefined,
      // Only meaningful against a baseline; without one every row would count.
      unusualCount: summary.baseline ? unusual.length : undefined,
      unusual: !summary.baseline ? [] : unusual.slice(0, MAX_ROWS).map((r) => ({
        location: place(sNames, r.location),
        locationContinent: continent(sContinents[r.location]),
        percentAbroad: percent(r.now.cross),
        usualPercentAbroad: r.baseline ? percent(r.baseline.cross) : undefined,
        servedFrom: r.movedTo ? city(r.movedTo as PlacedShare & { name?: string }) : undefined,
        addedMs: r.extraMs != null && r.extraMs >= 1 ? r.extraMs : undefined,
      })),
      abroadAsUsualCount: summary.baseline ? judged.usual.length : undefined,
    };
  });

  return {
    generated: utc(now),
    dataThrough: live.newest ? utc(Date.parse(live.newest) + 60000) : undefined,
    notes: {
      abroad: 'served from a Cloudflare location on a different continent than the probe',
      plansCheapestFirst: ROUTING_PLANS.map((p) => p.label),
      rightNowUsual: `each location's own level at this time of day over the previous ${LIVE_BASELINE_DAYS} days`,
      last24HoursUsual: `each location's own level over the ${summary?.baselineDays ?? 7} days before`,
    },
    rightNow: { minutes: LIVE_RECENT_MINUTES, plans: rightNow },
    last24Hours: last24Hours ? { plans: last24Hours } : undefined,
  };
}

export type RoutingDigestFacts = ReturnType<typeof routingDigest>;

const NUMBER = /\d+(?:\.\d+)?/g;

/**
 * Numbers in the summary that appear nowhere in the facts: the check that the model quoted
 * rather than invented. Compared as written, so "64%" matches a 64 and "18:05" matches a time.
 */
export function unverifiedNumbers(text: string, facts: unknown): string[] {
  const known = new Set(JSON.stringify(facts).match(NUMBER) ?? []);
  return [...new Set((text.match(NUMBER) ?? []).filter((n) => !known.has(n)))];
}
