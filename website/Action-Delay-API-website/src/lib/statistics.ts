/** Counts something a visitor did in the page statistics (Umami). Without its script, nothing happens. */
export function count(name: string, data?: Record<string, string | number>) {
  (globalThis as { umami?: { track(name: string, data?: object): void } }).umami?.track(name, data);
}
