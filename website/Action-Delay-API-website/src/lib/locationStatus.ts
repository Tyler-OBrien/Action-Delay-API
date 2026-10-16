import type { LocationInfo } from '../../models/cloudflare/locationinfo';
import type { JobLocation } from '../../models/cloudflare/location';

// Kept in sync with website/Action-Delay-API-website-bunny/src/lib/locationStatus.ts

export const OUR_ASN = 205398;

export const STATUS_URL = 'https://status.delay.chaika.me';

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

export type LiveStatus = 'active' | 'down' | 'disabled';

export interface LiveStatusResult {
	status: LiveStatus;
	lastRun: Date | null;
}

function latestRun(row: JobLocation): { time: number; status: string } {
	const current = Date.parse(row.currentRunTime);
	const last = Date.parse(row.lastRunTime);
	if (!Number.isNaN(current) && (Number.isNaN(last) || current >= last))
		return { time: current, status: row.currentRunStatus };
	return { time: last, status: row.lastRunStatus };
}

/**
 * Whether a location is actually being polled right now. Recent job activity wins over the
 * LocationData Enabled flag, which only changes on a successful colo lookup.
 */
export function liveStatus(loc: LocationInfo, jobRows: (JobLocation | undefined)[], now: number): LiveStatusResult {
	let newest: { time: number; status: string } | null = null;
	for (const row of jobRows) {
		if (!row) continue;
		const run = latestRun(row);
		if (Number.isNaN(run.time)) continue;
		if (!newest || run.time > newest.time) newest = run;
	}
	const lastRun = newest ? new Date(newest.time) : null;
	if (newest && now - newest.time <= ACTIVE_WINDOW_MS && !/error|fail/i.test(newest.status ?? ''))
		return { status: 'active', lastRun };
	return { status: loc.enabled ? 'down' : 'disabled', lastRun };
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

export function timeAgo(date: Date | null, now: number): string {
	if (!date) return 'never';
	const seconds = Math.max(0, Math.round((now - date.getTime()) / 1000));
	if (seconds < 90) return `${seconds}s ago`;
	const minutes = Math.round(seconds / 60);
	if (minutes < 90) return `${minutes}m ago`;
	const hours = Math.round(minutes / 60);
	if (hours < 48) return `${hours}h ago`;
	return `${Math.round(hours / 24)}d ago`;
}

export function asnLabel(asn: number | undefined): string {
	return asn != null && asn > 0 ? `AS${asn}` : 'AS ?';
}
