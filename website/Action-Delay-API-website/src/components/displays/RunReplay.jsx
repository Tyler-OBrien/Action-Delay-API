import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { formatDuration } from '../../lib/duration';
import { count as countEvent } from '../../lib/statistics';
import { isMain } from '../../lib/provider';
import { HEIGHT, landPath, mapLabels, mapX, mapY, roundTimes, timeLabel, timeScale, WIDTH } from '../../lib/flatMap';
import './displays.css';

const clock = (iso) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const dateAndClock = (iso) => new Date(iso).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const askedRun = () => new URLSearchParams(window.location.search).get('run');

/** Late: seconds behind most of the others, which distance can't explain. */
const LATE_MS = 5000, MAX_LABELS = 3;

function readRun(run) {
  const arrived = run.places.filter((p) => p.ms != null);
  if (!arrived.length) return null;
  const at = (share) => arrived[Math.max(0, Math.ceil(share * run.places.length) - 1)]?.ms ?? null;
  const half = at(0.5) ?? arrived.at(-1).ms, last = arrived.at(-1);
  const lateFrom = half + LATE_MS;
  const end = last.ms * 1.05;
  const start = Math.max(1, arrived[0].ms * 0.7);
  const late = arrived.filter((p) => p.ms >= lateFrom).reverse();
  return {
    arrived, missing: run.places.length - arrived.length, half, last, late, lateFrom,
    labels: mapLabels(late, run.places, (p) => `${p.city} ${formatDuration(p.ms)}`, MAX_LABELS).map((l) => ({ ...l, ms: late.find((p) => p.id === l.id).ms })),
    ...timeScale(start, end),
  };
}

/** Where the change was made, which explains why some locations are first. Cloudflare's own jobs are the ones without a provider in front. */
const PURGES = ['purge', 'purgetag'], CLOUDFLARE = [...PURGES, 'worker', 'wfp', 'dns', 'dnsfree', 'waf', 'pagerule', 'customhostnames'];
function startText(job, city) {
  if (isMain && PURGES.includes(job)) return `The purge starts in ${city} and spreads from there without going through Cloudflare's core, so nearby locations usually have it first.`;
  return `The change starts in ${city}${isMain && CLOUDFLARE.includes(job) ? ", next to Cloudflare's core" : ''}.`;
}

/** A diamond around the starting location, with its name up where there are no locations. */
function Start({ start, moving }) {
  const x = mapX(start.lon), y = mapY(start.lat), side = x > 200 ? -1 : 1;
  return (
    <g class="start" aria-hidden="true">
      {moving && <circle cx={x} cy={y} class="ring ring-start" />}
      <path d={`M${x + 11 * side} ${y}L${x + 30 * side} ${y - 40}`} class="start-line" />
      <path d={`M${x} ${y - 11}l11 11l-11 11l-11 -11z`} class="start-mark" />
      <text x={x + 26 * side} y={y - 46} text-anchor={side < 0 ? 'end' : 'start'} class="map-label">Starts in {start.city}</text>
    </g>
  );
}

const PLAY_MS = 6000;

/** Share of locations that have the change over time, which doubles as the replay's timeline. */
function Curve({ run, info, u, onSeek }) {
  const x = (ms) => (info.along(ms) * 1000).toFixed(1), y = (share) => (100 - share * 96).toFixed(1);
  let stairs = 'M0 100';
  info.arrived.forEach((p, i) => { stairs += `H${x(p.ms)}V${y((i + 1) / run.places.length)}`; });
  stairs += 'H1000';
  const seek = (e) => {
    const box = e.currentTarget.getBoundingClientRect();
    onSeek(Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)));
  };
  return (
    <div class="curve">
      <div class="curve-plot"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); seek(e); }}
        onPointerMove={(e) => { if (e.buttons) seek(e); }}>
        <svg viewBox="0 0 1000 100" preserveAspectRatio="none" aria-hidden="true">
          <path d={`M0 ${y(1)}H1000M0 ${y(0.5)}H1000`} class="curve-grid" />
          <path d={`${stairs}V100Z`} class="curve-area" />
          <path d={stairs} class="curve-line" />
        </svg>
        <span class="curve-label" style={{ top: `${y(1)}%` }}>all</span>
        <span class="curve-label" style={{ top: `${y(0.5)}%` }}>half</span>
        <span class="curve-head" style={{ left: `${u * 100}%` }} />
      </div>
      <input type="range" min="0" max="200" step="1" value={Math.round(u * 200)}
        aria-label="Time since the change" aria-valuetext={formatDuration(info.timeAt(u))} onInput={(e) => onSeek(Number(e.currentTarget.value) / 200)} />
      <div class="curve-axis" aria-hidden="true">{roundTimes(info).map((tick) => <span key={tick.ms} style={{ left: `${tick.at * 100}%` }}>{timeLabel(tick.ms)}</span>)}</div>
    </div>
  );
}

/** One run of a propagation job on a map: dots light up as each location gets the change. */
export default function RunReplay({ jobName }) {
  const [asked, setAsked] = useState(askedRun);
  const [run, setRun] = useState(null);
  const [failed, setFailed] = useState(false);
  /** How far along the scale the replay is, 0 to 1. */
  const [u, setU] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [tip, setTip] = useState(null);
  const info = useMemo(() => run && readRun(run), [run]);
  const land = useMemo(landPath, []);
  const position = useRef(0);
  const root = useRef(null);

  const load = useCallback(() => {
    let alive = true;
    setFailed(false);
    fetch(`/api/run?job=${encodeURIComponent(jobName)}${asked ? `&at=${encodeURIComponent(asked)}` : ''}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((body) => { if (alive) setRun(body); })
      .catch((error) => { console.warn('run replay:', error.message); if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [jobName, asked]);
  useEffect(load, [load]);

  const seek = (to) => { setPlaying(false); position.current = to; setU(to); };
  const play = () => {
    if (position.current >= 1) position.current = 0;
    setU(position.current);
    setPlaying(true);
  };

  // Plays once when it's first in view. With reduced motion it opens on the finished map instead.
  useEffect(() => {
    if (!info) return;
    setPlaying(false);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { position.current = 1; setU(1); return; }
    position.current = 0;
    setU(0);
    const seen = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { seen.disconnect(); setPlaying(true); } }, { threshold: 0.35 });
    seen.observe(root.current);
    return () => seen.disconnect();
  }, [info]);

  useEffect(() => {
    if (!playing || !info) return;
    const began = performance.now() - position.current * PLAY_MS;
    let frame = requestAnimationFrame(function step(now) {
      position.current = Math.min(1, Math.max(0, (now - began) / PLAY_MS));
      setU(position.current);
      if (position.current < 1) frame = requestAnimationFrame(step); else setPlaying(false);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, info]);

  const choose = (value) => {
    const url = new URL(window.location.href);
    if (value) url.searchParams.set('run', value); else url.searchParams.delete('run');
    window.history.replaceState(null, '', url);
    if (value === (asked ?? '')) load(); else setAsked(value || null);
  };

  if (failed || (run && !info)) return null;
  const done = u >= 1, t = info ? info.timeAt(u) : 0;
  const count = info ? info.arrived.filter((p) => p.ms <= t).length : 0;

  return (
    <section class="surface replay" ref={root} aria-label="Replay of one run" aria-busy={!info}>
      <header>
        <div>
          <h2>{info ? <>Half the locations had it in {formatDuration(info.half)}, {info.missing ? 'the last' : 'all of them'} in {formatDuration(info.last.ms)}.</> : 'Loading the latest run…'}</h2>
          <p class="text-gray">
            {info && <>
              {run.places.length} locations, {asked ? 'run' : 'latest run'} started {asked ? dateAndClock(run.time) : clock(run.time)}.
              {info.missing > 0 && ` ${info.missing} never saw it before we stopped waiting.`}
              {run.start && ` ${startText(jobName, run.start.city)}`}
            </>}
          </p>
        </div>
        {run?.slowest && (
          <div class="runs" role="group" aria-label="Which run to replay">
            <button type="button" aria-pressed={!asked} onClick={() => choose(null)}>Latest</button>
            <button type="button" aria-pressed={asked != null && run.time === new Date(run.slowest).toISOString()} onClick={() => choose(run.slowest)}>Slowest in 24 h</button>
          </div>
        )}
      </header>

      <div class="map">
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img"
          aria-label={info ? `World map. Half of ${run.places.length} locations had the change in ${formatDuration(info.half)}, the last after ${formatDuration(info.last.ms)}.${run.start ? ` The change was made in ${run.start.city}.` : ''}` : 'World map'}>
          <path d={land} class="land" />
          {info && run.places.map((p) => {
            const has = p.ms != null && p.ms <= t;
            const state = has ? (p.ms >= info.lateFrom ? 'late' : 'has') : p.ms == null && done ? 'never' : 'waits';
            return (
              <a key={p.id} href={`/locations/${p.id}/`} tabindex="-1" aria-hidden="true"
                onPointerEnter={() => setTip(p)} onPointerLeave={() => setTip(null)}>
                <circle cx={mapX(p.lon)} cy={mapY(p.lat)} r="13" class="hit" />
                {has && <circle cx={mapX(p.lon)} cy={mapY(p.lat)} class="ring" />}
                <circle cx={mapX(p.lon)} cy={mapY(p.lat)} class={`probe probe-${state}`} />
              </a>
            );
          })}
          {info && run.start && <Start start={run.start} moving={u > 0} />}
          {info?.labels.filter((l) => l.ms <= t).map((l) => (
            <text key={l.id} x={l.x + (l.left ? -9 : 9)} y={l.y + 4} text-anchor={l.left ? 'end' : 'start'} class="map-label">{l.text}</text>
          ))}
        </svg>
        {info && (
          <div class="map-clock" aria-hidden="true">
            <strong>{formatDuration(Math.min(t, info.last.ms))}</strong>
            <span>{count} of {run.places.length} have it</span>
          </div>
        )}
        {tip && (
          <div class="map-tip" style={{ left: `${(mapX(tip.lon) / WIDTH) * 100}%`, top: `${(mapY(tip.lat) / HEIGHT) * 100}%` }}>
            <strong>{tip.ms == null ? 'Never saw it' : formatDuration(tip.ms)}</strong> {tip.city} ({tip.id})
          </div>
        )}
      </div>

      {done && info?.late.length > 0 && (
        <p class="late-list"><strong>Late:</strong> {info.late.slice(0, MAX_LABELS).map((p) => `${p.city} ${formatDuration(p.ms)}`).join(', ')}{info.late.length > MAX_LABELS && ` and ${info.late.length - MAX_LABELS} more`}</p>
      )}

      {info && (
        <div class="replay-controls">
          <button type="button" onClick={() => { if (playing) return setPlaying(false); countEvent('Run replay', { job: jobName }); play(); }}>
            {playing ? 'Pause' : done ? 'Replay' : 'Play'}
          </button>
          <ul class="keys">
            {run.start && <li><i class="key-start" />Starts here</li>}
            <li><i class="key-dot key-waits" />Waiting</li>
            <li><i class="key-dot key-has" />Has it</li>
            {info.late.length > 0 && <li><i class="key-dot key-late" />Late</li>}
            {info.missing > 0 && <li><i class="key-dot key-never" />Never saw it</li>}
          </ul>
          <small class="text-gray">Map data © OpenStreetMap contributors</small>
        </div>
      )}
      {info && <Curve run={run} info={info} u={u} onSeek={seek} />}
    </section>
  );
}
