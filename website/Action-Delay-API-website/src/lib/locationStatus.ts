import type { LocationInfo } from '../../models/cloudflare/locationinfo';
import type { JobLocation } from '../../models/cloudflare/location';

// Kept in sync with website/Action-Delay-API-website-bunny/src/lib/locationStatus.ts

export const OUR_ASN = 205398;

export const STATUS_URL = 'https://status.delay.chaika.me';

export const OUR_NETWORK_NOTE =
	"Runs on our own network (AS205398), which gives us more control over how it connects than relying on a hosting provider's network.";

/** The API/data regions, matching the "Core" group on the status page. */
export const CORE_REGIONS = [
	{ key: 'AMS', label: 'Amsterdam', role: 'Serves data requests, live replica' },
	{ key: 'PDX', label: 'Portland', role: 'Primary database and API', primary: true },
	{ key: 'SIN', label: 'Singapore', role: 'Serves data requests, live replica' },
];

/** Jobs run every minute, so anything quieter than this isn't being polled. */
const ACTIVE_WINDOW_MS = 10 * 60_000;

/** ColoDataUpdateService refreshes every 30 minutes; a few missed cycles means its colo is stale. */
const COLO_STALE_MS = 2 * 60 * 60_000;

export type LiveStatus = 'active' | 'degraded' | 'down' | 'disabled';

export interface LiveStatusResult {
	status: LiveStatus;
}

function latestRun(row: JobLocation): { time: number; status: string } {
	const current = Date.parse(row.currentRunTime);
	const last = Date.parse(row.lastRunTime);
	if (!Number.isNaN(current) && (Number.isNaN(last) || current >= last))
		return { time: current, status: row.currentRunStatus };
	return { time: last, status: row.lastRunStatus };
}

const ROSTER_STATUS: Record<string, LiveStatus> = { ok: 'active', degraded: 'degraded', down: 'down' };

/**
 * Whether a location is actually being polled right now. The roster health checks (attached to
 * /v2/locations by the API) are the same verdict Core uses, so they win; without them, recent job
 * activity stands in. Either beats the LocationData Enabled flag, which only changes on a
 * successful colo lookup.
 */
export function liveStatus(loc: LocationInfo, jobRows: (JobLocation | undefined)[], now: number): LiveStatusResult {
	let newest: { time: number; status: string } | null = null;
	for (const row of jobRows) {
		if (!row) continue;
		const run = latestRun(row);
		if (Number.isNaN(run.time)) continue;
		if (!newest || run.time > newest.time) newest = run;
	}

	// A location taken out of the roster config is disabled, whatever its probes say.
	if (loc.roster?.disabled) return { status: 'disabled' };
	const rosterStatus = loc.roster ? ROSTER_STATUS[loc.roster.health] : undefined;
	if (rosterStatus) return { status: rosterStatus };

	if (newest && now - newest.time <= ACTIVE_WINDOW_MS && !/error|fail/i.test(newest.status ?? ''))
		return { status: 'active' };
	return { status: loc.enabled ? 'down' : 'disabled' };
}

export interface ResolvedColo {
	iata: string | null;
	/** True when falling back to an old LocationData snapshot rather than a live job result. */
	stale: boolean;
}

/** The colo a job last hit from this location, falling back to the periodic LocationData lookup. */
export function resolveColo(
	jobRow: JobLocation | undefined,
	loc: LocationInfo,
	coloIdToIATA: Map<number, string>,
	now: number,
): ResolvedColo {
	const live = jobRow?.coloId != null && jobRow.coloId > 0 ? coloIdToIATA.get(jobRow.coloId) : undefined;
	if (live) return { iata: live, stale: false };
	if (loc.coloId > 0) {
		const iata = coloIdToIATA.get(loc.coloId) ?? loc.iata ?? null;
		const updated = Date.parse(loc.lastUpdate);
		return { iata, stale: Number.isNaN(updated) || now - updated > COLO_STALE_MS };
	}
	return { iata: null, stale: false };
}

export function asnLabel(asn: number | undefined): string {
	return asn != null && asn > 0 ? `AS${asn}` : 'AS ?';
}
