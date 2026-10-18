// GET /api/served-from?location=BKK[&plans=free,spectrum][&from=&to=] -> where
// Cloudflare served that probe location, per plan: city shares, per-bucket shares,
// latency and distance. Defaults (Spectrum + Free, last 24 h) are what /locations
// uses; /routing-beta passes plans and its time range.
//
// The location and plans are checked against known values before they reach the
// GraphQL query, which is otherwise fixed. Answers are edge-cached for 5 minutes.

import type { APIRoute } from "astro";
import { graphqlEndpoint, json } from "../../lib/compare/runtime";
import {
  ROUTING_PLANS, citySharesOf, clampWindow, hourlyShares, placeShares, queryPlansServedFrom,
} from "../../lib/servedFrom";
import { edgeCache, loadPlaces, msParam } from "../../lib/servedFromServer";

export const prerender = false;

// /locations: Spectrum (shown there as "Enterprise") and Free.
const DEFAULT_PLANS = ["spectrum", "free"];

export const GET: APIRoute = async ({ request, url }) => {
  const location = url.searchParams.get("location")?.trim().toUpperCase() ?? "";
  if (!/^[A-Z0-9-]{2,12}$/.test(location)) return json({ error: "bad location" }, 400);

  const requested = (url.searchParams.get("plans") ?? DEFAULT_PLANS.join(",")).split(",").map((p) => p.trim()).filter(Boolean);
  const plans = ROUTING_PLANS.filter((p) => requested.includes(p.key));
  if (!plans.length || plans.length !== new Set(requested).size) return json({ error: "bad plans" }, 400);
  // Keep the caller's order (e.g. the selected plan before Enterprise).
  plans.sort((a, b) => requested.indexOf(a.key) - requested.indexOf(b.key));

  const window = clampWindow(msParam(url.searchParams.get("from")), msParam(url.searchParams.get("to")));

  const cache = edgeCache();
  const cacheKey = new Request(new URL(
    `/api/served-from?location=${location}&plans=${plans.map((p) => p.key).join(",")}&from=${window.from}&to=${window.to}`,
    request.url,
  ).toString());
  const hit = await cache?.match(cacheKey).catch(() => undefined);
  if (hit) return hit;

  let endpoint: string;
  try {
    endpoint = graphqlEndpoint();
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "not configured" }, 503);
  }

  let places;
  try {
    places = await loadPlaces();
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : "lookup failed" }, 502);
  }
  const loc = places.locationByName.get(location);
  if (!loc) return json({ error: "unknown location" }, 404);

  const raw = await queryPlansServedFrom(endpoint, plans, {
    from: window.from, to: window.to, maxPoints: 24, locationName: loc.locationName,
  });
  const result = Object.fromEntries(plans.map((p) => {
    const points = raw?.[p.key];
    if (!points?.length) return [p.key, null];
    return [p.key, {
      label: p.label,
      shares: placeShares(citySharesOf(points, places.coloIdToIATA), loc, places.coloByIATA),
      hourly: hourlyShares(points, places.coloIdToIATA),
    }];
  }));

  const resp = json({
    location: loc.locationName,
    locationName: loc.friendlyLocationName ?? loc.locationName,
    from: window.from,
    to: window.to,
    clamped: window.clamped,
    plans: result,
  });
  resp.headers.set("cache-control", `public, max-age=60, s-maxage=300`);
  // Don't pin an empty answer (e.g. a region whose proxy lacks perfProbes) for five minutes.
  if (cache && Object.values(result).some(Boolean)) await cache.put(cacheKey, resp.clone()).catch(() => undefined);
  return resp;
};
