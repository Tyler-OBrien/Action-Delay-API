import { useEffect, useMemo, useRef, useState } from 'react';
import { REGION_NAMES, REGION_ORDER } from '../../lib/compare/catalog';
import { formatDuration } from '../../lib/duration';
import { landPath, mapLabels, mapX, mapY, roundTimes, timeLabel, timeScale, viewOf } from '../../lib/flatMap';
import { middle } from '../../lib/middle';
import { FEW, placeShare, swarm, within } from '../../lib/places';
import { usePlaces } from '../../lib/usePlaces';
import { p90Note, PlaceRows } from './PlaceTable';
import './displays.css';

const MAX_LABELS = 3;
const WORKS = 0.95;

function headline(kind, times) {
  const quickest = formatDuration(times[0]), slowest = formatDuration(times.at(-1));
  const half = formatDuration(within(times, 0.5)), most = formatDuration(within(times, 0.9));
  if (kind === 'job') return times.length < FEW
    ? `The ${times.length} locations usually see the change in ${quickest} to ${slowest}.`
    : `Half of the locations usually see the change within ${half}, nine in ten within ${most}.`;
  return times.length < FEW
    ? `The ${times.length} locations usually get an answer in ${quickest} to ${slowest}.`
    : `Half of the locations usually get an answer within ${half}, nine in ten within ${most}.`;
}

/** The width of an element, once it's on screen. `assumed` is used for the server's version. */
function useWidth(assumed) {
  const ref = useRef(null), [width, setWidth] = useState(assumed);
  useEffect(() => {
    const seen = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    seen.observe(ref.current);
    return () => seen.disconnect();
  }, []);
  return [ref, width];
}

function Tip({ place, x, y }) {
  const share = placeShare(place);
  return (
    <div class="map-tip" style={{ left: x, top: y }}>
      <strong>{formatDuration(place.median)}</strong> {place.city} ({place.id})
      {share != null && share < WORKS && <span class="value-bad"> only {Math.floor(share * 100)}% worked</span>}
    </div>
  );
}

const depth = (scale, p) => ({ '--at': `${Math.round(scale.along(p.median) * 100)}%` });

/** `half`: drawn at about half the page's width, so its dots and labels are twice the size on the map. */
function TimesMap({ places, scale, active, onActive, half = false }) {
  const [land, setLand] = useState('');
  // Drawn in the browser: it's 50 KB of path that nobody needs in the HTML.
  useEffect(() => setLand(landPath()), []);
  const view = useMemo(() => viewOf(places), [places]), unit = (half ? 2 : 1) / view.zoom;
  const slowest = useMemo(() => mapLabels(places, places, (p) => `${p.city} ${formatDuration(p.median)}`, MAX_LABELS, 1 / unit), [places, unit]);
  const shown = places.find((p) => p.id === active);
  return (
    <div class="map times-map" style={{ '--unit': unit }}>
      <svg viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`} role="img"
        aria-label={`World map of ${places.length} locations. Slowest: ${places.slice(0, MAX_LABELS).map((p) => `${p.city} ${formatDuration(p.median)}`).join(', ')}.`}>
        <path d={land} class="land" />
        {/* Slowest last, so they're never under a quick neighbour. */}
        {[...places].reverse().map((p) => {
          const share = placeShare(p);
          return (
            <a key={p.id} href={`/locations/${p.id}/`} tabindex="-1" aria-hidden="true" onPointerEnter={() => onActive(p.id)} onPointerLeave={() => onActive(null)}>
              <circle cx={mapX(p.lon)} cy={mapY(p.lat)} r={13 * unit} class="hit" />
              <circle cx={mapX(p.lon)} cy={mapY(p.lat)} style={depth(scale, p)}
                class={`time-dot ${share != null && share < WORKS ? 'fails' : ''} ${active === p.id ? 'is-active' : ''}`} />
            </a>
          );
        })}
        {slowest.map((l) => (
          <text key={l.id} x={l.x + (l.left ? -9 : 9) * unit} y={l.y + 4 * unit} text-anchor={l.left ? 'end' : 'start'} class="map-label">{l.text}</text>
        ))}
      </svg>
      {shown && <Tip place={shown} x={`${((mapX(shown.lon) - view.x) / view.width) * 100}%`} y={`${((mapY(shown.lat) - view.y) / view.height) * 100}%`} />}
    </div>
  );
}

/** One row per region with a dot for each location, along the scale that colours the map. */
function RegionRows({ places, scale, active, onActive }) {
  const [ref, width] = useWidth(880);
  const size = width < 500 ? 8 : 10;
  const rows = useMemo(() => REGION_ORDER.flatMap((region) => {
    const own = places.filter((p) => p.region === region);
    if (!own.length) return [];
    const xs = own.map((p) => scale.along(p.median) * width), ys = swarm(xs, size + 1);
    const top = Math.min(...ys), height = Math.max(26, Math.max(...ys) - top + size + 10);
    const lift = (height - (Math.max(...ys) + top)) / 2;
    return [{ region, height, typical: middle(own.map((p) => p.median)), dots: own.map((p, i) => ({ p, x: xs[i], y: ys[i] + lift })) }];
  }), [places, scale, width]);
  const times = roundTimes(scale, width < 500 ? 0.2 : 0.1);
  return (
    <div class="regions" role="group" aria-label="Locations by region">
      <div class="regions-head" aria-hidden="true"><span>Region</span><span ref={ref} /><span>Median</span></div>
      {rows.map((row) => {
        const shown = row.dots.find((d) => d.p.id === active);
        return (
          <div class="region" key={row.region}>
            <span class="region-name">{REGION_NAMES[row.region] ?? row.region}</span>
            <div class="region-plot" style={{ height: `${row.height}px` }}>
              {times.map((t) => <span key={t.ms} class="region-line" style={{ left: `${t.at * 100}%` }} />)}
              <svg width={width} height={row.height} aria-hidden="true">
                {row.dots.map(({ p, x, y }) => {
                  const share = placeShare(p);
                  return (
                    <a key={p.id} href={`/locations/${p.id}/`} tabindex="-1" onPointerEnter={() => onActive(p.id)} onPointerLeave={() => onActive(null)}>
                      <circle cx={x} cy={y} r={size / 2} style={depth(scale, p)}
                        class={`row-dot ${share != null && share < WORKS ? 'fails' : ''} ${active === p.id ? 'is-active' : ''}`} />
                    </a>
                  );
                })}
              </svg>
              {shown && <Tip place={shown.p} x={`${shown.x}px`} y={`${shown.y}px`} />}
            </div>
            <strong>{formatDuration(row.typical)}</strong>
          </div>
        );
      })}
      <div class="region-axis" aria-hidden="true">
        <span />
        <div><div class="ramp" />{times.map((t) => <span key={t.ms} style={{ left: `${t.at * 100}%` }}>{timeLabel(t.ms)}</span>)}</div>
        <span />
      </div>
    </div>
  );
}

/**
 * Where a job is quick and where it isn't: each location's usual time on the map and in rows by region.
 * @param {{ jobName: string, kind: import('../../lib/places').JobKind, initial?: import('../../lib/places').PlaceTime[] | null, map?: boolean }} props
 */
export default function PlaceTimes({ jobName, kind, initial = null, map = true }) {
  const { places, label, loading, failed } = usePlaces(jobName, kind, initial);
  const [active, setActive] = useState(null);
  const info = useMemo(() => {
    const known = (places ?? []).filter((p) => p.lat != null);
    if (!known.length) return null;
    const times = known.map((p) => p.median).sort((a, b) => a - b);
    return { known, times, scale: timeScale(Math.max(0.5, times[0] * 0.88), Math.max(1, times.at(-1) * 1.08)) };
  }, [places]);

  if (failed && !info) return <section class="surface times"><p role="alert">The times by location didn't load. Reload the page to try again.</p></section>;
  if (places && !info) return null;
  const rows = info && info.known.length >= FEW;
  if (info && !map && !rows) return null;
  const shared = info && { places: info.known, scale: info.scale, active, onActive: setActive };
  const failing = info?.known.some((p) => (placeShare(p) ?? 1) < WORKS);
  return (
    <section class="surface times" aria-label="Times by location" aria-busy={loading || !info}>
      <header>
        <h2>{info ? headline(kind, info.times) : 'Loading the locations…'}</h2>
        <p class="text-gray">{info && `Each dot is a location's median, ${label}.`}{info && !rows && ` ${p90Note(kind)}`}</p>
      </header>
      {info && map && (rows ? <TimesMap {...shared} /> : <div class="map-beside"><TimesMap {...shared} half /><PlaceRows places={places} /></div>)}
      {rows && <p class="slowest-list"><strong>Slowest:</strong> {info.known.slice(0, MAX_LABELS).map((p) => `${p.city} ${formatDuration(p.median)}`).join(', ')}</p>}
      {rows && <RegionRows {...shared} />}
      {info && (map || failing) && (
        <footer>
          {failing && <span class="fails-key"><span />Under 95% of requests worked</span>}
          {map && <small class="text-gray">Map data © OpenStreetMap contributors</small>}
        </footer>
      )}
    </section>
  );
}
