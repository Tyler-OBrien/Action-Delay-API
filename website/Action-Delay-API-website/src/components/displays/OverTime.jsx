import { useEffect, useMemo, useRef, useState } from 'react';
import Plotly from 'plotly.js-basic-dist-min';
import { REGION_NAMES, REGION_ORDER } from '../../lib/compare/catalog';
import { cronLate, formatDuration } from '../../lib/duration';
import { useFailures } from '../../lib/failures';
import { INSIGHT_SOURCES, jobWindow, queryCompare, useSharedRange } from '../../lib/jobInsights';
import { DEFAULT_RANGE, isCustom, rangeWords, setSharedRange } from '../../lib/timeRange';
import { axis, baseLayout, isDarkMode, REGION_COLORS } from '../graph/chartTheme';
import './displays.css';

const MIN_ZOOM_MS = 5 * 60_000;
const QUANTILES = [
  { op: 'p99', label: 'p99', colors: ['#a3acc8', '#6474a2'], width: 1.5 },
  { op: 'p90', label: 'p90', colors: ['#b56ed6', '#9a58bd'], width: 1.5 },
  { op: 'median', label: 'Median', colors: ['#7611a6', '#d38bf8'], width: 2.5 },
];
/** p90 and p99 start switched off where they're this many times the median, because they would press it flat. */
const DWARFS = 4;

const NOUNS = {
  job: { time: 'Delay', failures: 'Failed runs' },
  perf: { time: 'Response time', failures: 'Failed requests' },
  ai: { time: 'Response time', failures: 'Failed requests' },
};

function lines(view, kind, jobName, regions) {
  const source = INSIGHT_SOURCES[kind], filters = { jobName: [jobName] };
  if (view === 'regions') return REGION_ORDER.filter((r) => regions[r]?.length).map((r) => ({
    label: REGION_NAMES[r], colors: [REGION_COLORS[r], REGION_COLORS[r]], width: 2,
    series: { family: source.locFamily, metric: source.locMetric, op: 'median', label: r, filters: { ...filters, locationName: regions[r] } },
  }));
  const metric = view === 'api' ? 'responseLatency' : source.metric;
  return QUANTILES.map((q) => ({ ...q, series: { family: source.family, metric, op: q.op, label: q.op, filters } }));
}
const top = (points) => Math.max(0, ...points.map((p) => p.y).filter(Number.isFinite));

/**
 * A job's times over the page's range, with its failures under them on the same axis. `regions` is region -> location
 * names. Dragging across the chart sets the page's range.
 */
export default function OverTime({ jobName, kind = 'job', regions = {} }) {
  const range = useSharedRange();
  const failures = useFailures(jobName, kind);
  const plot = useRef(null);
  const [view, setView] = useState('all');
  const [data, setData] = useState(null);
  /** The dates on the axis: { from, to }. */
  const [dates, setDates] = useState(null);
  const [failed, setFailed] = useState(false);
  /** Lines switched off or on by hand, by label. */
  const [chosen, setChosen] = useState({});
  const manyRegions = Object.keys(regions).length > 1;
  const cron = kind === 'job' && jobName === 'cron';
  const views = [
    ['all', manyRegions || kind !== 'job' ? 'All locations' : 'Delay'],
    ...(manyRegions ? [['regions', 'By region']] : []),
    ...(kind === 'job' && jobName !== 'cron' ? [['api', 'API call']] : []),
  ];

  useEffect(() => {
    let alive = true;
    setData(null);
    setFailed(false);
    const wanted = lines(view, kind, jobName, regions);
    // A cron run is a second early or late at random, so shorter steps would only show that.
    jobWindow(range, kind, jobName)
      .then(async (asked) => [asked, await queryCompare({ ...asked, maxPoints: cron ? 24 : 120, series: wanted.map((l) => l.series) })])
      .then(([asked, series]) => {
        if (!alive) return;
        setDates(asked);
        setData(wanted.map((l, i) => ({ ...l, points: ((series.find((s) => s.label === l.series.label) ?? series[i])?.points ?? []).map((p) => (cron && p.y != null ? { ...p, y: cronLate(p.y) } : p)) })).filter((l) => l.points.length));
      })
      .catch((error) => { console.warn('over time:', error.message); if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [jobName, kind, view, range]);

  const hidden = useMemo(() => {
    const median = data?.find((l) => l.label === 'Median');
    const starts = (l) => cron || !median || top(l.points) <= DWARFS * top(median.points);
    return new Set((data ?? []).filter((l) => !(chosen[l.label] ?? starts(l))).map((l) => l.label));
  }, [data, chosen]);

  const draw = () => {
    const node = plot.current;
    if (!node || !data?.length) return;
    const isDark = isDarkMode(), shown = data.filter((l) => !hidden.has(l.label));
    const highest = Math.max(...shown.map((l) => top(l.points)), 0);
    const [div, unit] = highest >= 60_000 ? [60_000, 'min'] : highest >= 1000 ? [1000, 's'] : [1, 'ms'];
    const bad = failures?.times.length ? failures.times : null;
    const traces = shown.map((l) => ({
      x: l.points.map((p) => new Date(p.x)), y: l.points.map((p) => p.y / div), customdata: l.points.map((p) => formatDuration(p.y)),
      type: 'scatter', mode: 'lines', name: l.label, connectgaps: true,
      line: { color: l.colors[isDark ? 1 : 0], width: l.width }, hovertemplate: `${l.label} <b>%{customdata}</b><extra></extra>`,
    }));
    if (bad) traces.push({
      x: bad.map((f) => new Date(f.x)), y: bad.map((f) => f.count), customdata: bad.map((f) => f.texts.join('<br>')),
      type: 'bar', yaxis: 'y2', name: NOUNS[kind].failures, marker: { color: isDark ? '#f87171' : '#dc2626' },
      hovertemplate: '%{customdata}<extra></extra>',
    });
    const { from, to } = dates;
    const base = baseLayout(isDark);
    Plotly.react(node, traces, {
      ...base,
      margin: { l: 62, r: 12, t: 8, b: 44 },
      showlegend: false,
      hoversubplots: 'axis',
      dragmode: 'zoom',
      bargap: 0.1,
      // Date objects: Plotly takes text without a zone as local time.
      xaxis: axis(isDark, { type: 'date', range: [new Date(from), new Date(to)], anchor: bad ? 'y2' : 'y', ticks: 'outside', ticklen: 8, tickcolor: 'rgba(0,0,0,0)' }),
      yaxis: axis(isDark, { ticksuffix: ` ${unit}`, fixedrange: true, rangemode: 'tozero', domain: [bad ? 0.24 : 0, 1], nticks: 6 }),
      ...(bad && { yaxis2: axis(isDark, { fixedrange: true, rangemode: 'tozero', domain: [0, 0.14], tick0: 0, dtick: Math.max(1, Math.ceil(Math.max(...bad.map((f) => f.count)) / 2)), tickformat: 'd' }) }),
    }, { responsive: true, displaylogo: false, displayModeBar: false });
    node.removeAllListeners?.('plotly_relayout');
    node.on('plotly_relayout', (e) => {
      const a = Date.parse(e['xaxis.range[0]']), b = Date.parse(e['xaxis.range[1]']);
      if (b - a >= MIN_ZOOM_MS) setSharedRange({ from: a, to: b });
      else if (e['xaxis.autorange'] && isCustom(range)) setSharedRange(DEFAULT_RANGE);
    });
  };
  useEffect(draw, [data, hidden, failures]);
  useEffect(() => {
    window.addEventListener('themeChange', draw);
    return () => window.removeEventListener('themeChange', draw);
  });
  useEffect(() => () => { if (plot.current) Plotly.purge(plot.current); }, []);

  const toggle = (label) => setChosen((before) => ({ ...before, [label]: hidden.has(label) }));
  const dark = typeof document !== 'undefined' && isDarkMode();
  return (
    <section class="surface over-time" aria-label={`${NOUNS[kind].time} over time`}>
      <header>
        <div>
          <h2>{`${NOUNS[kind].time}, ${rangeWords(range)}`}</h2>
          <p class="text-gray">{view === 'api' ? 'How long the provider’s API took to accept the change.' : view === 'regions' ? 'The median in each region.' : manyRegions || kind !== 'job' ? 'All locations together.' : 'Every run.'} Drag across the chart to zoom in.</p>
        </div>
        {views.length > 1 && (
          <div class="runs" role="group" aria-label="What to show">
            {views.map(([id, name]) => <button key={id} type="button" aria-pressed={view === id} onClick={() => setView(id)}>{name}</button>)}
          </div>
        )}
      </header>
      <ul class="line-keys">
        {(data ?? []).slice().sort((a, b) => (view === 'regions' ? 0 : b.width - a.width || (a.label === 'p90' ? -1 : 1))).map((l) => (
          <li key={l.label}>
            <button type="button" aria-pressed={!hidden.has(l.label)} onClick={() => toggle(l.label)}><i style={{ background: l.colors[dark ? 1 : 0] }} />{l.label}</button>
          </li>
        ))}
        {data?.length > 0 && failures?.times.length > 0 && <li class="failures-key"><i />{NOUNS[kind].failures}</li>}
      </ul>
      <div class="over-time-plot" aria-busy={!data && !failed}>
        {!data?.length && <p role="status">{failed ? 'The chart didn’t load. Try another range, or reload the page.' : data ? 'Nothing was measured in this range.' : 'Loading the chart…'}</p>}
        <div ref={plot} />
      </div>
    </section>
  );
}
