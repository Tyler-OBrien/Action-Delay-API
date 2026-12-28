import { formatValue, rawValue } from './compare/scale';
export function formatDuration(ms: number | undefined | null): string {
    return formatValue(ms ?? null, 'ms');
}
export function durationParts(ms: number | undefined | null): string[] {
    const text = formatDuration(ms);
    return text === '—' ? ['—', ''] : text.split(' ');
}
export function rawDuration(ms: number | undefined | null): string {
    return rawValue(ms ?? null, 'ms');
}
/** Cron's figure is the time since its previous run, and it runs once a minute. Its delay is what's over that. */
export const cronLate = (gapMs: number): number => Math.max(0, gapMs - 60_000);

/** A delay job's time in words. */
export function jobDuration(jobName: string, ms: number | undefined | null): string {
    return formatDuration(jobName === 'cron' && ms ? cronLate(ms) : ms);
}
/** Cron's latest run. About half of them come a little early, to make up for the one before. */
export function cronRun(gapMs: number | undefined | null): string {
    if (!gapMs) return formatDuration(gapMs);
    return cronLate(gapMs) < 1 ? 'On time' : `Delayed by ${jobDuration('cron', gapMs)}`;
}
