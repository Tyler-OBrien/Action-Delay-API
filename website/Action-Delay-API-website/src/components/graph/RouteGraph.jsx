import { useState, useEffect, useCallback, useRef } from 'react';
import * as Plotly from 'plotly.js-basic-dist-min'
import { isDarkMode, themeColors, baseLayout, axis } from './chartTheme';

const SELECT_OPTIONS = [
  { value: 30 * 60 * 1000, label: 'Last 30 minutes' },
  { value: 6 * 60 * 60 * 1000, label: 'Last 6 hours' },
  { value: 24 * 60 * 60 * 1000, label: 'Last 24 hours' },
  { value: 7 * 24 * 60 * 60 * 1000, label: 'Last 7 days' },
  { value: 30 * 24 * 60 * 60 * 1000, label: 'Last 30 days' }
];
const processRouteData = (points, primaryRegion, showPercentage = false) => {
  const regionMap = new Map();
  const regions = new Set();

  // Define consistent region ordering (for non-primary regions)
  const regionOrder = ['NA', 'EU', 'APAC', 'OC', 'ENAM', 'WNAM', 'EEUR', 'WEUR'];

  points.forEach(point => {
    const timestamp = new Date(point.timePeriod).getTime();
    regions.add(point.region);

    if (!regionMap.has(timestamp)) {
      regionMap.set(timestamp, new Map());
    }
    const timeRegions = regionMap.get(timestamp);
    timeRegions.set(point.region, (timeRegions.get(point.region) || 0) + point.eventCount);
  });

  // Get all unique timestamps and sort them
  const allTimestamps = Array.from(regionMap.keys()).sort((a, b) => a - b);

  // Separate primary region from others
  const otherRegions = Array.from(regions).filter(region => region.toUpperCase() !== primaryRegion.toUpperCase());

  // Sort other regions by predefined order, with unknown regions at the end
  const sortedOtherRegions = otherRegions.sort((a, b) => {
    const indexA = regionOrder.indexOf(a);
    const indexB = regionOrder.indexOf(b);

    // If both regions are in the predefined order, sort by their position
    if (indexA !== -1 && indexB !== -1) {
      return indexA - indexB;
    }
    // If only one is in the predefined order, prioritize it
    if (indexA !== -1) return -1;
    if (indexB !== -1) return 1;
    // If neither is in the predefined order, sort alphabetically
    return a.localeCompare(b);
  });

  // Primary region first (bottom of stack), then other regions
  const finalRegionOrder = [];

  // Add primary region first if it exists in the data
  const primaryRegionInData = Array.from(regions).find(region => region.toUpperCase() === primaryRegion.toUpperCase());
  if (primaryRegionInData) {
    finalRegionOrder.push(primaryRegionInData);
  }

  // Add other regions
  finalRegionOrder.push(...sortedOtherRegions);

  // Pre-calculate totals for each timestamp when showing percentages
  const timestampTotals = new Map();
  if (showPercentage) {
    allTimestamps.forEach(timestamp => {
      const regions = regionMap.get(timestamp);
      const total = Array.from(regions.values()).reduce((sum, count) => sum + count, 0);
      timestampTotals.set(timestamp, total);
    });
  }

  return finalRegionOrder.map(region => {
    // Create data for ALL timestamps, not just ones where this region has data
    const data = allTimestamps.map(timestamp => {
      const regionCount = regionMap.get(timestamp)?.get(region) || 0;
      let value = regionCount;

      if (showPercentage) {
        // Always calculate percentage, even for 0 values
        const total = timestampTotals.get(timestamp) || 0;
        value = total > 0 ? (regionCount / total) * 100 : 100;
      }

      return {
        x: timestamp,
        y: value,
        rawCount: regionCount
      };
    });

    return {
      name: region,
      data: data
    };
  });
};


const TimeRangeSelector = ({ value, onChange, customLabel }) => {
  return (
    <select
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

const PlotlyChart = ({ data, timeRange, customRange, label, height, onZoom, regionName, showPercentage }) => {
  const chartRef = useRef(null);
  const plotting = useRef(null);
  const [isDark, setIsDark] = useState(isDarkMode);

  const updateChart = useCallback(() => {
    if (!chartRef.current || !data.length) return;

    const endDate = Date.now();
    const startDate = customRange?.min ??
      (endDate - timeRange);

    // Define colors for each region
    const regionColors = {
      'NA': '#3B82F6',    // Blue
      'EU': '#10B981',    // Green
      'APAC': '#F59E0B',  // Amber
      'OC': '#EF4444',    // Red
      'ENAM': '#8B5CF6',  // Violet
      'WNAM': '#06B6D4',  // Cyan
      'EEUR': '#84CC16',  // Lime
      'WEUR': '#F97316'   // Orange
    };

    const plotlyData = data.map((series, index) => {
      const totalRequests = series.data.reduce((sum, point) => sum + point.rawCount, 0);
      const displayName = `${series.name} (${totalRequests.toLocaleString()})`;

      return {
        x: series.data.map(d => new Date(d.x)),
        y: series.data.map(d => d.y),
        type: 'bar',
        name: displayName,
        marker: {
          color: regionColors[series.name] || '#6B7280'
        },
        customdata: series.data.map(d => ({
          rawCount: d.rawCount,
          percentage: d.rawCount > 0 && showPercentage ? d.y : null
        })),
        // The unified hover box header already shows the date.
        hovertemplate: showPercentage
          ? `<b>%{fullData.name}</b>: %{y:.1f}% (%{customdata.rawCount:,} requests)<extra></extra>`
          : `<b>%{fullData.name}</b>: %{y:,} requests<extra></extra>`
      };
    });

    const yAxisTitle = showPercentage ? 'Percentage (%)' : 'Request Count';
    const chartTitle = showPercentage
      ? `${label} - Request Percentage by Executing Region`
      : `${label} - Request Count by Executing Region`;

    const layout = {
      ...baseLayout(isDark),
      title: {
        text: chartTitle,
        x: 0.5,
        font: { color: themeColors(isDark).textStrong, size: 16 }
      },
      xaxis: axis(isDark, { title: 'Time', type: 'date', range: [new Date(startDate), new Date(endDate)] }),
      yaxis: axis(isDark, {
        title: yAxisTitle,
        fixedrange: true,
        ...(showPercentage && { range: [0, 100], ticksuffix: '%' })
      }),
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
    // Start each redraw after the previous one settles: a second newPlot (or a purge)
    // landing mid-draw makes Plotly's own completion step throw.
    const plot = Promise.resolve(plotting.current).catch(() => {})
      .then(() => (chartRef.current === node ? Plotly.newPlot(node, plotlyData, layout, config) : null));
    plotting.current = plot;
    plot.finally(() => { if (plotting.current === plot) plotting.current = null; });
    plot.then((drawn) => {
      if (!drawn || chartRef.current !== node) return;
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
  }, [data, timeRange, customRange, label, height, isDark, regionName, showPercentage]);

  useEffect(() => {
    const node = chartRef.current;
    if (!node) return;
    const observer = new ResizeObserver(() => { if (node._fullLayout && !plotting.current) Plotly.Plots.resize(node); });
    observer.observe(node);
    // Switching plan or range unmounts this chart while newPlot may still be drawing;
    // purge once it has finished. The node is discarded anyway.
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
          No routing data available in selected time frame
        </div>
      ) : (
        <div ref={chartRef} style={{ width: '100%', height: typeof height === 'number' ? `${height}px` : height }} />
      )}
    </div>
  );
};

const RouteGraph = ({ endpoint, label = 'Route Graph', height = 'var(--monitor-chart-height)', regionName, timeRange, customRange, customLabel, onTimeRangeChange, onZoom, showPercentage = false }) => {
  const [data, setData] = useState([]);
  const lastFetchRef = useRef(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const fetchData = useCallback(async () => {
    const fetchId = Symbol();
    lastFetchRef.current = fetchId;
    setIsLoading(true);
    setLoadError(false);
    setData([]);

    try {
      const endDateFetch = Date.now();
      const startDateFetch = customRange?.min ??
        (endDateFetch - timeRange);

      const response = await fetch(
        `https://delay.cloudflare.chaika.me/${endpoint}?` +
        `StartDateTime=${new Date(startDateFetch).toISOString()}&` +
        `EndDateTime=${new Date(Math.min(endDateFetch, Date.now())).toISOString()}&` +
        `Metrics=MedianEdgeResponseLatency`
      );

      if (!response.ok) throw new Error(`Chart request failed (${response.status})`);
      const responseJson = await response.json();

      // Only update if this is still the latest fetch
      if (lastFetchRef.current === fetchId) {
        // Handle different possible response structures
        const points = responseJson?.data?.points || responseJson?.points || [];
        const processedData = processRouteData(points, regionName, showPercentage);
        setData(processedData);
        setIsLoading(false);
      }
    } catch (error) {
      console.error('Error fetching routing data:', error);
      if (lastFetchRef.current === fetchId) {
        setData([]);
        setLoadError(true);
        setIsLoading(false);
      }
    }
  }, [endpoint, timeRange, customRange, showPercentage, regionName]);

  const handleZoomed = (range) => {
    onZoom(range);
  };

  // Fetch data when dependencies change
  useEffect(() => {
    fetchData();
    return () => { lastFetchRef.current = null; };
  }, [fetchData]);

  // Loading and error states take the chart's height, so the page doesn't jump when it lands.
  const reserve = isLoading || loadError;
  return (
    <div className="w-full">
      <div role="status" className={`chart-state${reserve ? ' flex items-center justify-center' : ''}`}
        style={reserve ? { minHeight: typeof height === 'number' ? `${height}px` : height } : undefined}>{isLoading ? 'Loading chart…' : loadError ? 'Chart unavailable. Try another range or reload.' : data.length === 0 ? 'No readings in this period.' : null}</div>
      <div className="w-full">
        {!isLoading && !loadError && data.length > 0 && <PlotlyChart
          data={data}
          timeRange={timeRange}
          customRange={customRange}
          label={label}
          height={height}
          onZoom={handleZoomed}
          regionName={regionName}
          showPercentage={showPercentage}
        />}
      </div>
    </div>
  );
};

export default RouteGraph;
