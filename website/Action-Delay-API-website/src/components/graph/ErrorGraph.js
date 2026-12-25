import { useState, useEffect, useCallback, useRef } from 'react';
import * as Plotly from 'plotly.js-basic-dist-min'
import { isDarkMode, themeColors, baseLayout, axis, ERROR_COLORS } from './chartTheme';
import { completeBuckets } from './analytics';
import { initialGraphState, setSharedRange, useSharedRangeSync } from '../../lib/timeRange';
import { API_URL } from '../../lib/provider';

const SELECT_OPTIONS = [
  { value: 30 * 60 * 1000, label: 'Last 30 minutes' },
  { value: 6 * 60 * 60 * 1000, label: 'Last 6 hours' },
  { value: 24 * 60 * 60 * 1000, label: 'Last 24 hours' },
  { value: 7 * 24 * 60 * 60 * 1000, label: 'Last 7 days' },
  { value: 30 * 24 * 60 * 60 * 1000, label: 'Last 30 days' },
  { value: Number.MAX_VALUE, label: 'All data' }
];

const processErrorData = (data, start, end) => {
  const errorMap = new Map();
  const errorTypes = new Set();

  completeBuckets(data, start, end).forEach(point => {
    const timestamp = new Date(point.timePeriod).getTime();
    errorTypes.add(point.error);

    if (!errorMap.has(timestamp)) {
      errorMap.set(timestamp, new Map());
    }
    const timeErrors = errorMap.get(timestamp);
    timeErrors.set(point.error, (timeErrors.get(point.error) || 0) + point.count);
  });

  return Array.from(errorTypes).map(errorType => ({
    name: errorType,
    data: Array.from(errorMap.entries())
      .map(([timestamp, errors]) => ({
        x: timestamp,
        y: errors.get(errorType) || 0
      }))
      .sort((a, b) => a.x - b.x)
  }));
};

const TimeRangeSelector = ({ value, onChange, customLabel }) => {
  return (
    <select aria-label="Time range"
      value={value}
      onChange={onChange}
      className="bg-gray-50 dark:bg-slate-800 border border-gray-300 text-gray-900 text-sm rounded-lg focus:ring-blue-500 focus:border-blue-500 p-2.5 mr-1 dark:bg-gray-700 dark:border-gray-600 dark:text-white"
    >
      {SELECT_OPTIONS.map(option => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
      {customLabel && (
        <option value="custom">{customLabel}</option>
      )}
    </select>
  );
};

const PlotlyChart = ({ data, timeRange, customRange, label, height, onZoom }) => {
  const chartRef = useRef(null);
  const plotting = useRef(null);
  const [isDark, setIsDark] = useState(isDarkMode);

  const updateChart = useCallback(() => {
    if (!chartRef.current || !data.length) return;

    const endDate = customRange?.max ?? Date.now();
    const startDate = customRange?.min ??
      (timeRange === Number.MAX_VALUE ? new Date(2023, 8).getTime() : endDate - timeRange);


    const plotlyData = data.map((series, index) => {
      const [, errorCode = ''] = series.name.match(/\[(.*?)\]/) || [];
      const errorMessage = series.name.split(']:')[1]?.trim().split('.')[0] || series.name;
      const total = series.data.reduce((sum, point) => sum + point.y, 0);
      const displayName = `[${errorCode}] ${errorMessage.substring(0, 50)}${errorMessage.length > 50 ? '...' : ''} (${total})`;

      return {
        x: series.data.map(d => new Date(d.x)),
        y: series.data.map(d => d.y),
        type: 'bar',
        name: displayName,
        marker: { color: ERROR_COLORS[index % ERROR_COLORS.length] },
        hovertemplate: `<b>%{fullData.name}</b><br>` +
                       `Date: %{x|%b %d, %Y}<br>` +
                       `Count: %{y}<br>` +
                       `<extra></extra>`
      };
    });

    const layout = {
      ...baseLayout(isDark),
      title: {
        text: `${label} - Error Occurrences`,
        x: 0.5,
        font: { color: themeColors(isDark).textStrong, size: 16 }
      },
      xaxis: axis(isDark, { title: 'Date', type: 'date', range: [new Date(startDate), new Date(endDate)] }),
      yaxis: axis(isDark, { title: 'Error Count', fixedrange: true }),
      barmode: 'stack',
      height: typeof height === 'number' ? height : undefined,
      showlegend: true,
    };

    const config = {
      displayModeBar: true,
      modeBarButtonsToRemove: ['pan2d', 'select2d', 'lasso2d', 'autoScale2d'],
      displaylogo: false,
      responsive: true
    };

    const node = chartRef.current;
    plotting.current = Plotly.newPlot(node, plotlyData, layout, config);
    plotting.current.then(() => {
      if (chartRef.current !== node) return;
      const handleRelayout = (eventData) => {
        if (eventData['xaxis.range[0]'] && eventData['xaxis.range[1]']) {
          const minDate = new Date(eventData['xaxis.range[0]']);
          const maxDate = new Date(eventData['xaxis.range[1]']);
          const timeDiff = maxDate.getTime() - minDate.getTime();

          if (timeDiff >= 5 * 60 * 1000) {
            onZoom({
              min: minDate.getTime(),
              max: maxDate.getTime()
            });
          }
        }
      };

      node.on('plotly_relayout', handleRelayout);
    });
  }, [data, timeRange, customRange, label, height, isDark]);

  useEffect(() => {
    const node = chartRef.current;
    if (!node) return;
    const observer = new ResizeObserver(() => { if (node._fullLayout) Plotly.Plots.resize(node); });
    observer.observe(node);
    // A range change can unmount this chart while newPlot is still drawing; purging then
    // makes Plotly's own completion step throw, so wait for it. The node is discarded anyway.
    return () => {
      observer.disconnect();
      Promise.resolve(plotting.current).catch(() => {}).finally(() => Plotly.purge(node));
    };
  }, []);

  // Cleanup event listeners
  useEffect(() => {
    return () => {
      if (chartRef.current && chartRef.current.removeAllListeners) {
        chartRef.current.removeAllListeners('plotly_relayout');
      }
    };
  }, []);

  // Update chart when dependencies change
  useEffect(() => {
    updateChart();
  }, [updateChart]);

  // Handle theme changes
  useEffect(() => {
    const handleThemeChange = () => {
      setIsDark(isDarkMode());
    };

    window.addEventListener('themeChange', handleThemeChange);

    return () => {
      window.removeEventListener('themeChange', handleThemeChange);
    };
  }, []);

  return (
    <div>
      {data.length === 0 ? (
        <div className="flex items-center justify-center h-96 text-gray-500">
          No error data available in selected time frame
        </div>
      ) : (
        <div ref={chartRef} style={{ width: '100%', height: typeof height === 'number' ? `${height}px` : height }} />
      )}
    </div>
  );
};

// sharedRange: follow the page-wide range selector instead of this graph's own dropdown.
const ErrorGraph = ({ endpoint = 'api/errors', label = 'Error Graph', fullscreen = false, sharedRange = false }) => {
  const [initialRange] = useState(() => initialGraphState(sharedRange, 24 * 60 * 60 * 1000));
  const [timeRange, setTimeRange] = useState(initialRange.timeRange);
  const [customRange, setCustomRange] = useState(initialRange.custom);
  const [customLabel, setCustomLabel] = useState(initialRange.label);
  const [data, setData] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const lastFetchRef = useRef(null);

  const fetchData = useCallback(async () => {
    const fetchId = Symbol();
    lastFetchRef.current = fetchId;
    setIsLoading(true);
    setLoadError(false);
    setData([]);

    try {
      const endDateFetch = customRange?.max ?? Date.now();
      const startDateFetch = customRange?.min ??
        (timeRange === Number.MAX_VALUE ? new Date(2023, 8).getTime() : endDateFetch - timeRange);

      const response = await fetch(
        `${API_URL}/${endpoint}?` +
        `StartDateTime=${new Date(startDateFetch).toISOString()}&` +
        `EndDateTime=${new Date(Math.min(endDateFetch, Date.now())).toISOString()}&` +
        `Metrics=AvgRunLength`
      );

      if (!response.ok) throw new Error(`Chart request failed (${response.status})`);
      const { data: responseData } = await response.json();

      // Only update if this is still the latest fetch
      if (lastFetchRef.current === fetchId) {
        const processedData = processErrorData(responseData, startDateFetch, endDateFetch);
        setData(processedData);
        setIsLoading(false);
      }
    } catch (error) {
      if (lastFetchRef.current !== fetchId) return;
      setLoadError(true);
      console.error('Error fetching data:', error);
      setIsLoading(false);
    }
  }, [endpoint, timeRange, customRange]);

  const handleTimeRangeChange = (event) => {
    const value = Number(event.target.value);
    setTimeRange(value);
    setCustomRange(null);
    setCustomLabel(null);
  };

  useSharedRangeSync(sharedRange, (range) => {
    setTimeRange(range.timeRange);
    setCustomRange(range.custom);
    setCustomLabel(range.label);
  });

  const handleZoomed = (range) => {
    if (sharedRange) {
      setSharedRange({ from: range.min, to: range.max });
      return;
    }
    const minDate = new Date(range.min);
    const maxDate = new Date(range.max);
    const monthDay = new Intl.DateTimeFormat('default', { month: 'short', day: 'numeric' });

    setTimeRange('custom');
    setCustomRange({ min: range.min, max: range.max });
    setCustomLabel(`${monthDay.format(minDate)} -> ${monthDay.format(maxDate)}`);
  };

  // Fetch data when dependencies change
  useEffect(() => {
    fetchData();
    return () => { lastFetchRef.current = null; };
  }, [fetchData]);

  return (
    <div className="w-full p-4">
      {!sharedRange && <div className="mb-4">
        <TimeRangeSelector
          value={timeRange}
          onChange={handleTimeRangeChange}
          customLabel={customLabel}
        />
      </div>}

      <div role="status" className="chart-state">{isLoading ? 'Loading chart…' : loadError ? 'Chart unavailable. Try another range or reload.' : data.length === 0 ? 'No recorded errors in this period.' : null}</div>
      <div className="w-full">
        {isLoading && data.length === 0 ? (
          <div
            className="w-full animate-pulse bg-gray-200 dark:bg-gray-700 rounded-sm"
            style={{ height: fullscreen ? '800px' : 'var(--monitor-chart-height)' }}
          />
        ) : loadError || data.length === 0 ? null : (
          <PlotlyChart
            data={data}
            timeRange={timeRange}
            customRange={customRange}
            label={label}
            height={fullscreen ? 800 : 'var(--monitor-chart-height)'}
            onZoom={handleZoomed}
          />
        )}
      </div>
    </div>
  );
};

export default ErrorGraph;
