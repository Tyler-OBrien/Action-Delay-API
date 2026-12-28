// The flat dot map on job pages: Web Mercator, cropped to where probes are. Units are SVG units, 1000 across.

import { LAND } from '../data/landMask';

const WEST = -128, NORTH = 64, SOUTH = -42;
export const WIDTH = 1000;
const mercator = (lat: number) => (1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2;
const WORLD = WIDTH / (1 - (WEST + 180) / 360);
export const mapX = (lon: number) => ((lon + 180) / 360) * WORLD - (WORLD - WIDTH);
export const mapY = (lat: number) => (mercator(lat) - mercator(NORTH)) * WORLD;
export const HEIGHT = Math.round(mapY(SOUTH));

interface Spot { lat: number; lon: number }

/** Every land dot as one path of zero-length round strokes, so the theme can colour it and it costs one element. */
export function landPath(): string {
  const bits = atob(LAND.mask), cell = WORLD / LAND.cols;
  let path = '';
  for (let i = 0; i < LAND.cols * LAND.rows; i++) {
    if (!(bits.charCodeAt(i >> 3) & (128 >> (i & 7)))) continue;
    const x = ((i % LAND.cols) + 0.5) * cell - (WORLD - WIDTH);
    const y = (mercator(LAND.top) - mercator(NORTH)) * WORLD + (Math.floor(i / LAND.cols) + 0.5) * cell;
    if (x > 0 && y > 0 && y < HEIGHT) path += `M${x.toFixed(1)} ${y.toFixed(1)}h0`;
  }
  return path;
}

export interface View { x: number; y: number; width: number; height: number; zoom: number }
const WHOLE: View = { x: 0, y: 0, width: WIDTH, height: HEIGHT, zoom: 1 };
const MAX_ZOOM = 3.4, MARGIN = 45;

/** The part of the map to show: all of it, or closer in when every location is in one corner of the world. */
export function viewOf(spots: Spot[]): View {
  if (!spots.length) return WHOLE;
  const xs = spots.map((s) => mapX(s.lon)), ys = spots.map((s) => mapY(s.lat));
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const zoom = Math.min(MAX_ZOOM, WIDTH / (right - left + 2 * MARGIN), HEIGHT / (bottom - top + 2 * MARGIN));
  if (zoom < 1.5) return WHOLE;
  const width = WIDTH / zoom, height = Math.max(width * 0.42, bottom - top + 2 * MARGIN);
  // Sideways it may run past the map's edge, which is sea, so the locations stay in the middle.
  return { x: (left + right - width) / 2, y: Math.min(HEIGHT - height, Math.max(0, (top + bottom - height) / 2)), width, height, zoom };
}

export interface MapLabel { id: string; x: number; y: number; text: string; left: boolean }

/** Labels for the first few of `wanted` that have room, each on the side where it covers fewer dots. */
export function mapLabels<T extends Spot & { id: string }>(wanted: T[], all: T[], text: (spot: T) => string, max: number, zoom = 1): MapLabel[] {
  const unit = 1 / zoom, labels: MapLabel[] = [];
  for (const p of wanted) {
    if (labels.length >= max) break;
    const x = mapX(p.lon), y = mapY(p.lat), words = text(p);
    const covers = (side: number) => all.filter((o) => {
      const away = (mapX(o.lon) - x) * side;
      return o !== p && away > 0 && away < (12 + words.length * 7.5) * unit && Math.abs(mapY(o.lat) - y) < 13 * unit;
    }).length;
    const left = x > 900 || (x > 200 && covers(-1) < covers(1));
    if (labels.every((l) => Math.abs(l.x - x) > 75 * unit || Math.abs(l.y - y) > 16 * unit)) labels.push({ id: p.id, x, y, text: words, left });
  }
  return labels;
}

export interface TimeScale {
  start: number;
  end: number;
  /** Time -> 0 to 1 along the scale, and back. */
  along: (ms: number) => number;
  timeAt: (u: number) => number;
}

/** A log scale: most locations are quick and a few take many times longer. */
export const timeScale = (start: number, end: number): TimeScale => ({
  start, end,
  along: (ms) => Math.min(1, Math.max(0, Math.log(ms / start) / Math.log(end / start))),
  timeAt: (u) => start * (end / start) ** u,
});

/** Round times along the scale, `gap` or more apart. A short scale gets finer steps, so it isn't left with one. */
export function roundTimes({ start, end, along }: TimeScale, gap = 0.13): { ms: number; at: number }[] {
  const pick = (steps: number[]) => {
    const shown: { ms: number; at: number }[] = [];
    for (let decade = 1; decade <= end; decade *= 10) {
      for (const step of steps) {
        const ms = decade * step, at = along(ms);
        if (ms > start && ms < end && at > 0.04 && at < 0.96 && shown.every((t) => Math.abs(t.at - at) >= gap)) shown.push({ ms, at });
      }
    }
    return shown;
  };
  const coarse = pick([1, 2, 5]);
  return coarse.length > 2 ? coarse : pick([1, 1.5, 2, 3, 4, 5, 6, 7, 8, 9]);
}
export const timeLabel = (ms: number) => (ms < 1000 ? `${ms} ms` : ms < 60_000 ? `${ms / 1000} s` : `${(ms / 60_000).toFixed(1)} min`);
