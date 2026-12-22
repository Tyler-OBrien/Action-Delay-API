// Logic checks for /routing (src/lib/servedFrom.ts): what counts as rerouted, what counts as
// unusual, and the Live snapshot. Run with `pnpm test:routing`.
import assert from 'node:assert/strict';
import {
  LIVE_BASELINE_DAYS, LIVE_MINUTES, ROUTING_PLANS,
  cellKind, cellSegments, citySharesOf, clampWindow, coloIdOf, continentOf, continentStats,
  abroadShares, groupReroutes, isUnusual, judgeRerouteRows, liveSnapshot, placeShares, queryPlansServedFrom, queryRoutingCounts, regionStatus,
  rerouteRows, sameHoursWindows, sharesByLocation, usualShares, verdictFor, RANGE_UNUSUAL_EXCESS,
} from '../src/lib/servedFrom.ts';
import { abroadByBucket, abroadByHour, regionPoints } from '../src/lib/regionRouting.ts';

const MIN = 60_000;
const H = 60 * MIN;
const near = (a, b, msg) => assert(Math.abs(a - b) < 1e-9, `${msg}: ${a} vs ${b}`);

// Fixture: a probe in Denver (NA). DEN is its own city, ORD a slower one at home, FRA abroad.
const colos = [
  { ID: 1, IATA: 'DEN', niceName: 'Denver', lat: 39.7, long: -104.9, cfRegionLB: 'WNAM' },
  { ID: 2, IATA: 'ORD', niceName: 'Chicago', lat: 41.9, long: -87.6, cfRegionLB: 'ENAM' },
  { ID: 3, IATA: 'FRA', niceName: 'Frankfurt', lat: 50.1, long: 8.7, cfRegionLB: 'WEU' },
];
const coloIdToIATA = new Map(colos.map((c) => [c.ID, c.IATA]));
const coloByIATA = new Map(colos.map((c) => [c.IATA, c]));
const locationByName = new Map([
  ['DEN', { locationName: 'DEN', locationLatitude: 39.7, locationLongitude: -104.9 }],
  ['FRA', { locationName: 'FRA', locationLatitude: 50.1, locationLongitude: 8.7 }],
]);
const continents = { DEN: 'NA', FRA: 'EU' };
const pt = (locationName, locationId, count, medianResponseLatency, time = '2026-12-01T00:00:00Z') =>
  ({ time, locationName, locationId, count, medianResponseLatency });
const placed = (points) => Object.fromEntries([...sharesByLocation(points, coloIdToIATA)].map(([loc, shares]) =>
  [loc, placeShares(shares, locationByName.get(loc), coloByIATA)]));

// Colo ids: -1 is stored unsigned; failures carry an empty id.
{
  assert.equal(coloIdOf('12'), 12);
  assert.equal(coloIdOf(12), 12);
  for (const none of [null, '', '4294967295', '4.294967295e9', -1, 'abc']) assert.equal(coloIdOf(none), -1, `${none} is no colo`);
}

// City shares: unknown last, shares over every probe, count-weighted median.
{
  const shares = citySharesOf([pt('DEN', '', 10, 0), pt('DEN', '1', 60, 10), pt('DEN', '1', 20, 30), pt('DEN', '3', 10, 150), pt('DEN', '2', 0, 5)], coloIdToIATA);
  assert.deepEqual(shares.map((s) => s.iata), ['DEN', 'FRA', '?']);
  near(shares[0].share, 0.8, 'DEN share');
  near(shares[2].share, 0.1, 'unknown share');
  assert.equal(shares[0].medianMs, 10, 'median weighted by count');
  assert.deepEqual(citySharesOf([], coloIdToIATA), []);
}

// Continents come from the colo's LB region.
{
  assert.equal(continentOf('wnam'), 'NA');
  assert.equal(continentOf('EEU'), 'EU');
  assert.equal(continentOf('ME'), 'ME');
  assert.equal(continentOf('nope'), null);
  assert.equal(continentOf(null), null);
}

// Cell kinds: another continent wins; at home it's fast within 20 ms of the best, else slower.
{
  const s = (iata, continent, medianMs) => ({ iata, continent, medianMs, share: 1, count: 1, km: 0 });
  assert.equal(cellKind(s('FRA', 'EU', 5), 10, 'NA'), 'otherContinent', 'abroad even when fast');
  assert.equal(cellKind(s('DEN', 'NA', 29), 10, 'NA'), 'fast');
  assert.equal(cellKind(s('ORD', 'NA', 30), 10, 'NA'), 'slowSameContinent');
  assert.equal(cellKind(s('?', null, null), 10, 'NA'), 'unknown');
  assert.equal(cellKind(s('DEN', 'NA', null), 10, 'NA'), 'unknown');
  assert.equal(cellKind(s('DEN', 'NA', 10), 10, null), 'unknown', 'no home continent');
  const seg = cellSegments([{ ...s('DEN', 'NA', 10), count: 6 }, { ...s('ORD', 'NA', 40), count: 2 }, { ...s('FRA', 'EU', 150), count: 1 }, { ...s('?', null, null), count: 1 }], 10, 'NA');
  near(seg.fast, 0.6, 'fast'); near(seg.slowSameContinent, 0.2, 'slow'); near(seg.otherContinent, 0.1, 'other'); near(seg.unknown, 0.1, 'unknown');
}

// Rerouted = another continent, at NOTABLE_SHARE (5%) or more. A slower city at home isn't.
{
  const plans = {
    free: placed([pt('DEN', '1', 90, 10), pt('DEN', '3', 10, 150), pt('FRA', '3', 100, 8)]),
    pro: placed([pt('DEN', '1', 96, 10), pt('DEN', '3', 4, 150)]),
    business: placed([pt('DEN', '1', 50, 10), pt('DEN', '2', 50, 45)]),
  };
  const free = rerouteRows('free', plans, ['DEN', 'FRA'], continents);
  assert.deepEqual(free.map((r) => r.location), ['DEN']);
  assert.equal(free[0].nearest.iata, 'DEN');
  assert.equal(free[0].movedTo.iata, 'FRA');
  assert.equal(free[0].extraMs, 140);
  assert.equal(free[0].crossContinent, true);
  near(free[0].atNearest, 0.9, 'share at the nearest PoP');
  assert.deepEqual(rerouteRows('pro', plans, ['DEN'], continents), [], '4% abroad is below the bar');
  assert.deepEqual(rerouteRows('business', plans, ['DEN'], continents), [], 'a slower city at home is not a reroute');

  const stats = Object.fromEntries(continentStats(plans, continents).map((s) => [s.plan, s]));
  near(stats.free.crossShare, 10 / 200, 'free cross share pools locations');
  near(stats.business.crossShare, 0, 'business never left the continent');
  near(stats.business.avgAddedMs, 17.5, 'half the requests 35 ms slower than the nearest PoP');
  near(stats.business.slowShare, 0.5, 'half the requests 20 ms+ slower');

  const usual = usualShares(plans, continents);
  near(usual.free.DEN.cross, 0.1, 'free cross'); near(usual.free.DEN.off, 0.1, 'free off');
  near(usual.business.DEN.cross, 0, 'business cross'); near(usual.business.DEN.off, 0.5, 'business off counts the slower city');

  // Judged against a baseline: 10% now vs 8% usual is routine, vs 1% is not.
  const now = usual.free;
  assert.equal(judgeRerouteRows(free, now, { DEN: { off: 0.08, cross: 0.08 } }, continents).usual.length, 1);
  const flagged = judgeRerouteRows(free, now, { DEN: { off: 0.01, cross: 0.01 } }, continents);
  assert.deepEqual(flagged.sections.find((s) => s.key === 'NA').rows.map((r) => r.location), ['DEN']);
  assert.equal(flagged.usual.length, 0);
  assert.equal(judgeRerouteRows(free, now, null, continents).usual.length, 0, 'without a baseline everything is unusual');
  assert.equal(judgeRerouteRows(free, now, {}, continents).usual.length, 0, 'a location missing from the baseline was never abroad');
}

// Unusual: well above the location's own normal.
{
  assert.equal(isUnusual({ off: 0.2, cross: 0.2 }, { off: 0.18, cross: 0.18 }), false);
  assert.equal(isUnusual({ off: 1, cross: 1 }, { off: 0, cross: 0 }), true);
  assert.equal(isUnusual({ off: 0.25, cross: 0.25 }, { off: 0, cross: 0 }), true, 'the bar is inclusive');
  assert.equal(isUnusual({ off: 0.9, cross: 0.1 }, { off: 0, cross: 0 }), false, 'only the other-continent share counts');
  assert.equal(isUnusual({ off: 0.2, cross: 0.2 }, null), true, 'no baseline: every reroute counts');
  assert.equal(isUnusual({ off: 0.1, cross: 0.1 }, { off: 0.04, cross: 0.04 }, RANGE_UNUSUAL_EXCESS), true);

  assert.equal(verdictFor(0.3, null), 'normal');
  assert.equal(verdictFor(0.2, 0.04), 'high');
  assert.equal(verdictFor(0.1, 0.04), 'elevated');
  assert.equal(verdictFor(0.26, 0.2), 'normal', '6 points up but under 1.5x');
  const st = regionStatus({ DEN: { cross: 0.4, baselineCross: 0.1 }, FRA: { cross: 0, baselineCross: null } }, continents, 'NA');
  assert.equal(st.count, 1); near(st.now, 0.4, 'now'); near(st.usual, 0.1, 'usual'); assert.equal(st.verdict, 'high');
}

// Live's baseline: the same three hours on each of the previous seven days, never today.
{
  const now = Date.parse('2026-12-17T20:00:00Z');
  const windows = sameHoursWindows(now);
  assert.equal(windows.length, LIVE_BASELINE_DAYS);
  assert.equal(new Date(windows[0].from).toISOString(), '2026-12-10T18:30:00.000Z');
  assert.equal(new Date(windows.at(-1).to).toISOString(), '2026-12-16T21:30:00.000Z');
  for (const [i, w] of windows.entries()) {
    assert.equal(w.to - w.from, 3 * H);
    assert.equal(new Date((w.from + w.to) / 2).getUTCHours(), 20, 'centred on the current hour');
    assert(w.to <= now - 22 * H, 'ends well before now');
    if (i) assert(w.from > windows[i - 1].to, 'oldest first, no overlap');
  }
}

// The usual level: counts from the rollup, one root per window, pooled per plan and location.
{
  const realFetch = globalThis.fetch;
  let sent;
  const job = Object.fromEntries(ROUTING_PLANS.map((p) => [p.key, p.job]));
  const row = (plan, locationName, locationId, countRequests) => ({ jobName: job[plan] ?? plan, locationName, locationId, countRequests });
  globalThis.fetch = async (_url, init) => {
    sent = JSON.parse(init.body).query;
    const roots = [...sent.matchAll(/(w\d+): routingCounts/g)].map((m) => m[1]);
    return new Response(JSON.stringify({ data: Object.fromEntries(roots.map((r) => [r, { points: [
      row('free', 'DEN', '1', 6), row('free', 'DEN', '2', 2), row('free', 'DEN', '3', 2), // 2 of 10 abroad
      row('free', 'DEN', '', 50), row('free', 'DEN', '999', 50), // failed, and an unlisted PoP
      row('pro', 'FRA', '3', 5), row('some-other-job', 'DEN', '3', 5), row('free', 'XXX', '1', 5),
    ] }])) }));
  };
  try {
    const windows = sameHoursWindows(Date.parse('2026-12-17T20:00:00Z'));
    const points = await queryRoutingCounts('http://x/graphql', ROUTING_PLANS, windows);
    assert.equal((sent.match(/routingCounts\(/g) ?? []).length, 7, 'one root per window');
    assert(sent.includes('from:"2026-12-10T18:30:00.000Z", to:"2026-12-10T21:29:00.000Z", maxPoints:1'), 'stops before the next bucket');
    const usual = abroadShares(points, ROUTING_PLANS, coloIdToIATA, coloByIATA, continents);
    assert.deepEqual(Object.keys(usual), ROUTING_PLANS.map((p) => p.key));
    near(usual.free.DEN.cross, 0.2, 'another continent only, over known PoPs');
    near(usual.pro.FRA.cross, 0, 'at home');
    assert.deepEqual(Object.keys(usual.free), ['DEN'], 'locations with no known continent are left out');

    globalThis.fetch = async () => new Response(JSON.stringify({ errors: [{ message: 'no such field' }] }));
    assert.equal(await queryRoutingCounts('http://x/graphql', ROUTING_PLANS, windows), null, 'errors give null');
  } finally {
    globalThis.fetch = realFetch;
  }
}

// perfProbes for every plan: one root over all of them, split back by job, or one root each when bucketed.
{
  const realFetch = globalThis.fetch;
  let sent;
  globalThis.fetch = async (_url, init) => {
    sent = JSON.parse(init.body).query;
    const roots = [...sent.matchAll(/(p\d+): perfProbes/g)].map((m) => m[1]);
    return new Response(JSON.stringify({ data: Object.fromEntries(roots.map((r) => [r, { points: [
      { ...pt('DEN', '1', 10, 10), jobName: ROUTING_PLANS[0].job },
      { ...pt('DEN', '3', 1, 150), jobName: ROUTING_PLANS[5].job },
      { ...pt('DEN', '3', 1, 150), jobName: 'some-other-job' },
    ] }])) }));
  };
  try {
    const raw = await queryPlansServedFrom('http://x/graphql', ROUTING_PLANS, { from: 0, to: H, maxPoints: 1 });
    assert.equal((sent.match(/perfProbes\(/g) ?? []).length, 1);
    assert.equal(raw.free.length, 1);
    assert.equal(raw.spectrum.length, 1);
    assert.equal(raw.pro.length, 0);
    assert.equal(raw.free[0].jobName, undefined, 'jobName is split off');
    await queryPlansServedFrom('http://x/graphql', ROUTING_PLANS, { from: 0, to: H, maxPoints: 18 });
    assert.equal((sent.match(/perfProbes\(/g) ?? []).length, ROUTING_PLANS.length);

    globalThis.fetch = async () => new Response(JSON.stringify({ errors: [{ message: 'no such field' }] }));
    assert.equal(await queryPlansServedFrom('http://x/graphql', ROUTING_PLANS, { from: 0, to: H, maxPoints: 1 }), null, 'errors give null');
  } finally {
    globalThis.fetch = realFetch;
  }
}

// Live: DEN goes abroad for the last 4 minutes; FRA's probes start failing; the minute still
// filling is dropped.
{
  const now = Date.parse('2026-12-17T20:16:30Z');
  const newest = Date.parse('2026-12-17T20:15:00Z');
  const points = [];
  for (let i = 0; i < LIVE_MINUTES + 2; i++) {
    const t = newest - i * MIN;
    const time = new Date(t).toISOString();
    if (i < 4) points.push(pt('DEN', '3', 4, 150, time), pt('DEN', '1', 1, 10, time));
    else points.push(pt('DEN', '1', 5, 10, time));
    if (i < 2) points.push(pt('FRA', '', 5, 0, time));
    else points.push(pt('FRA', '3', 5, 8, time));
  }
  // The filling minute, and a newer one with too few probes to be complete.
  points.push(pt('DEN', '3', 5, 150, new Date(newest + 2 * MIN).toISOString()));
  points.push(pt('DEN', '1', 1, 10, new Date(newest + MIN).toISOString()));
  const snap = liveSnapshot({ free: points, pro: [] }, { coloIdToIATA, coloByIATA, locationByName, locationContinents: continents }, now);

  assert.equal(snap.newest, '2026-12-17T20:15:00.000Z', 'newest complete minute');
  assert.equal(snap.minutes.length, LIVE_MINUTES);
  const den = snap.plans.free.locations.DEN;
  near(den.cross, 16 / 25, 'four of the last five minutes are 80% abroad');
  assert.equal(den.rerouted, true);
  assert.equal(den.since, '2026-12-17T20:12:00.000Z', 'streak start');
  assert.equal(den.sinceStart, false);
  assert.equal(den.movedTo.iata, 'FRA');
  assert.equal(den.movedTo.extraMs, 140);
  assert.equal(den.strip.filter((c) => c && c.cross >= 0.2).length, 4);

  const fra = snap.plans.free.locations.FRA;
  assert.equal(fra.rerouted, false);
  near(fra.cross, 0, 'failed probes are not counted as abroad');
  near(snap.plans.free.noColo.FRA, 10 / 25, 'but the location is named as failing');
  assert.equal(snap.plans.free.noColo.DEN, undefined);
  near(snap.plans.free.recent.cross, 16 / 40, 'plan share leaves failed probes out');
  assert.equal(snap.plans.free.recent.rerouted, 1);
  assert.deepEqual(snap.plans.pro.locations, {});

  // Every recent probe failing: the location has no shares to show, but is still named.
  const dead = [];
  for (let i = 0; i < LIVE_MINUTES; i++) dead.push(pt('FRA', i < 5 ? '' : '3', 5, i < 5 ? 0 : 8, new Date(newest - i * MIN).toISOString()));
  const snap2 = liveSnapshot({ free: dead }, { coloIdToIATA, coloByIATA, locationByName, locationContinents: continents }, now);
  assert.equal(snap2.plans.free.locations.FRA, undefined);
  near(snap2.plans.free.noColo.FRA, 1, 'all failing');

  assert.equal(liveSnapshot({ free: [] }, { coloIdToIATA, coloByIATA, locationByName, locationContinents: continents }, now).newest, null);
}

// Live ordering: new streaks first (newest first), then whole-window ones, then ones easing off;
// routine reroutes go in their own list.
{
  const e = (location, extra) => ({ location, continent: 'NA', off: 0.5, cross: 0.5, extraMs: 100, since: null, sinceStart: false, usual: false, ...extra });
  const g = groupReroutes([
    e('EASING'),
    e('ALLWIN', { sinceStart: true }),
    e('OLDER', { since: '2026-12-17T20:05:00.000Z' }),
    e('NEWER', { since: '2026-12-17T20:10:00.000Z' }),
    e('ROUTINE', { usual: true }),
    e('EUROPE', { continent: 'EU', since: '2026-12-17T20:10:00.000Z' }),
    e('ASIA', { continent: 'AS', sinceStart: true }),
  ]);
  const rows = (key) => g.sections.find((s) => s.key === key).rows.map((r) => r.location);
  assert.deepEqual(rows('NA'), ['NEWER', 'OLDER', 'ALLWIN', 'EASING']);
  assert.deepEqual(rows('EU'), ['EUROPE']);
  assert.deepEqual(rows('other'), ['ASIA']);
  assert.deepEqual(g.usual.map((r) => r.location), ['ROUTINE']);
}

// Hour of day: share abroad per UTC hour, per probe continent.
{
  const at = (timePeriod, region, eventCount) => ({ timePeriod, region, eventCount });
  const points = [
    at('2026-12-02T05:30:00Z', 'NA', 1), at('2026-12-01T05:00:00Z', 'NA', 2), at('2026-12-01T05:00:00Z', 'EU', 1),
    at('2026-12-01T06:00:00Z', 'AS', 3), at('2026-12-01T07:00:00Z', 'NA', 0),
  ];
  const hours = abroadByHour(points, 'NA');
  assert.equal(hours.length, 24);
  near(hours[5], 0.25, '05 UTC, both days pooled');
  assert.equal(hours[6], 1, 'everything left');
  assert.equal(hours[7], null, 'no requests is not 0%');
  const bars = abroadByBucket(points, 'NA');
  assert.deepEqual(bars.times, ['2026-12-01T05:00:00Z', '2026-12-01T06:00:00Z', '2026-12-02T05:30:00Z'].map(Date.parse), 'oldest first');
  near(bars.shares[0], 1 / 3, 'one of three abroad');
  assert.equal(bars.shares[2], 0);
  assert.deepEqual(abroadByBucket([], 'NA'), { times: [], shares: [] });
}

// The same question is asked once while the page is open; a failed answer isn't kept.
{
  const realFetch = globalThis.fetch;
  let calls = 0, ok = false;
  globalThis.fetch = async () => { calls++; return new Response(JSON.stringify({ data: { points: [{ timePeriod: '2026-12-01T05:00:00Z', region: 'NA', eventCount: 1 }] } }), { status: ok ? 200 : 500 }); };
  try {
    const ask = () => regionPoints('job', 'NA', { from: 0, to: H }, 10);
    await assert.rejects(ask);
    ok = true;
    assert.equal((await ask()).length, 1);
    await ask();
    assert.equal(calls, 2);
  } finally { globalThis.fetch = realFetch; }
}

// Windows: snapped so cache keys repeat, capped at 30 days.
{
  const now = Date.parse('2026-12-17T20:07:00Z');
  const day = clampWindow(null, null, now);
  assert.equal(new Date(day.to).toISOString(), '2026-12-17T20:10:00.000Z');
  assert.equal(day.to - day.from, 24 * H + 10 * MIN);
  assert.equal(day.clamped, false);
  const long = clampWindow(now - 90 * 24 * H, now, now);
  assert.equal(long.clamped, true);
  assert.equal(long.to - long.from, 30 * 24 * H);
  assert.equal(new Date(long.to).toISOString(), '2026-12-17T21:00:00.000Z', 'long windows snap to the hour');
}

// The digest's facts: rounded numbers and names only, unusual before routine, and the check
// that a summary quotes rather than invents.
{
  const { routingDigest, unverifiedNumbers } = await import('../src/lib/routingDigest.ts');
  const now = Date.parse('2026-12-17T20:16:30Z');
  const newest = Date.parse('2026-12-17T20:15:00Z');
  const points = [];
  for (let i = 0; i < LIVE_MINUTES; i++) {
    const time = new Date(newest - i * MIN).toISOString();
    points.push(i < 4 ? pt('DEN', '3', 5, 150, time) : pt('DEN', '1', 5, 10, time), pt('FRA', i < 5 ? '' : '3', 5, i < 5 ? 0 : 8, time));
  }
  const live = liveSnapshot({ free: points }, { coloIdToIATA, coloByIATA, locationByName, locationContinents: continents }, now);
  Object.assign(live.plans.free.locations.DEN, { baselineCross: 0.02, usual: false });
  const facts = routingDigest({ ...live, locationContinents: continents, locationNames: { DEN: 'Denver', FRA: 'FRA' } }, null, now);
  assert.equal(facts.dataThrough, '20:16 UTC');
  assert.equal(facts.last24Hours, undefined);
  const free = facts.rightNow.plans[0];
  assert.equal(free.plan, 'Free');
  assert.equal(free.unusualCount, 1);
  assert.deepEqual(free.unusual[0], {
    location: 'Denver (DEN)', locationContinent: 'North America', percentAbroad: 80, usualPercentAbroad: 2,
    servedFrom: 'Frankfurt (FRA)', servedFromContinent: 'Europe', addedMs: 140, duration: 'since 20:12 UTC',
  });
  assert.deepEqual(free.regions.northAmerica, { locations: 1, percentAbroad: 80, usualPercentAbroad: 2, verdict: 'high' });
  assert.deepEqual(free.probesFailing, [{ location: 'FRA', percentOfProbes: 100 }]);

  // Routine reroutes are counted, not described; the range view judges against its own baseline.
  live.plans.free.locations.DEN.usual = true;
  const plans = { free: placed([pt('DEN', '1', 90, 10), pt('DEN', '3', 10, 150)]) };
  const summary = { plans, stats: continentStats(plans, continents), baseline: { free: { DEN: { off: 0.01, cross: 0.01 } } }, baselineDays: 7, locationContinents: continents };
  const both = routingDigest({ ...live, locationContinents: continents, locationNames: {} }, summary, now);
  assert.equal(both.rightNow.plans[0].unusualCount, 0);
  assert.deepEqual(both.rightNow.plans[0].abroadAsUsual, ['DEN to Frankfurt (FRA)']);
  assert.deepEqual(both.last24Hours.plans[0], {
    plan: 'Free', percentAbroad: 10, averageAddedMs: 14, unusualCount: 1,
    unusual: [{ location: 'DEN', locationContinent: 'North America', percentAbroad: 10, usualPercentAbroad: 1, servedFrom: 'Frankfurt (FRA)', addedMs: 140 }],
    abroadAsUsualCount: 0,
  });

  assert.deepEqual(unverifiedNumbers('Denver is 80% abroad since 20:12 UTC, +140 ms.', facts), []);
  assert.deepEqual(unverifiedNumbers('Denver is 85% abroad, adding 140 ms, up 3x.', facts), ['85', '3']);
}

console.log('routing logic: ok');
