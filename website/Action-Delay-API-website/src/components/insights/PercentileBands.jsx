import { useEffect, useRef, useState } from 'react';
import Plotly from 'plotly.js-basic-dist-min';
import { axis, baseLayout, isDarkMode, themeRelayout } from '../graph/chartTheme';
import { formatValue } from '../../lib/compare/scale';
import { INSIGHT_SOURCES, queryCompare, specWindow, useSharedRange } from '../../lib/jobInsights';

const LINES = [
  { op: 'p99', label: 'p99', color: '#ef4444', width: 1.5, dash: 'dot' },
  { op: 'p90', label: 'p90', color: '#f59e0b', width: 1.5, dash: 'dash' },
  { op: 'median', label: 'Median', color: '#7611a6', width: 2.5, dash: 'solid' },
];

/** Median, p90 and p99 of the job's main metric over the page's shared range. */
export default function PercentileBands({ jobName, kind = 'job', title = '' }) {
  const source = INSIGHT_SOURCES[kind];
  const range = useSharedRange();
  const plotRef = useRef(null);
  const [series, setSeries] = useState(null);

  useEffect(() => {
    let alive = true;
    setSeries(null);
    queryCompare({
      ...specWindow(range), maxPoints: 120,
      series: LINES.map((l) => ({ family: source.family, metric: source.metric, op: l.op, label: l.label, filters: { jobName: [jobName] } })),
    })
      .then((s) => { if (alive) setSeries(s); })
      .catch(() => { if (alive) setSeries([]); });
    return () => { alive = false; };
  }, [jobName, kind, range]);

  const hasData = series?.some((s) => s.points?.length);

  useEffect(() => {
    const node = plotRef.current;
    if (!node || !hasData) return;
    const isDark = isDarkMode();
    const byLabel = (l, i) => series.find((x) => x.label === l.label) ?? series[i];
    const maxY = Math.max(...series.flatMap((s) => (s.points ?? []).map((p) => p.y)).filter(Number.isFinite), 0);
    const [div, unit] = maxY >= 60_000 ? [60_000, 'min'] : maxY >= 1000 ? [1000, 's'] : [1, 'ms'];
    const traces = LINES.map((l, i) => {
      const pts = byLabel(l, i)?.points ?? [];
      return {
        x: pts.map((p) => new Date(p.x)), y: pts.map((p) => p.y / div),
        customdata: pts.map((p) => formatValue(p.y, 'ms')),
        type: 'scatter', mode: 'lines', name: l.label, connectgaps: true,
        line: { color: l.color, width: l.width, dash: l.dash, shape: 'spline' },
        hovertemplate: `<b>${l.label}</b> %{customdata}<extra></extra>`,
      };
    });
    const { from: start, to: end } = specWindow(range);
    const layout = {
      ...baseLayout(isDark),
      showlegend: true,
      legend: { orientation: 'h', y: 1.12 },
      hovermode: 'x unified',
      // Date objects, not ISO strings: Plotly reads zoneless strings as local time, which pushed
      // the axis end hours past "now" (the traces are Date objects too).
      xaxis: axis(isDark, { type: 'date', range: [new Date(start), new Date(end)] }),
      yaxis: axis(isDark, { title: source.noun, ticksuffix: ` ${unit}`, fixedrange: true, rangemode: 'tozero' }),
    };
    Plotly.newPlot(node, traces, layout, { responsive: true, displaylogo: false, displayModeBar: false });
  }, [series, hasData]);

  useEffect(() => {
    const node = plotRef.current;
    const onTheme = () => { if (node?._fullLayout) Plotly.relayout(node, themeRelayout(isDarkMode())); };
    window.addEventListener('themeChange', onTheme);
    return () => { window.removeEventListener('themeChange', onTheme); if (node) Plotly.purge(node); };
  }, []);

  if (series && !hasData) return null;
  return (
    <section class="surface p-4" aria-label={`${source.noun} percentiles`}>
      <div class="flex items-baseline justify-between gap-2 flex-wrap mb-2">
        <h2 class="font-semibold text-lg">{title || `${source.noun} percentiles`}</h2>
        <span class="text-gray text-xs">Median, p90 and p99 over the selected range</span>
      </div>
      {!series && <p role="status" class="chart-state" style={{ minHeight: 'var(--monitor-chart-height)' }}>Loading chart…</p>}
      <div ref={plotRef} style={{ height: 'var(--monitor-chart-height)', width: '100%', display: hasData ? 'block' : 'none' }} />
    </section>
  );
}
