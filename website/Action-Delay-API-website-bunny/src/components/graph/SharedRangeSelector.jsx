import { useEffect, useState } from 'react';
import {
  DEFAULT_RANGE, RANGE_PRESETS, getSharedRange, isCustom, rangeLabel, setSharedRange, subscribeSharedRange,
} from '../../lib/timeRange';

/** The page-wide range picker in the job info strip; every graph given `sharedRange` follows it. */
export default function SharedRangeSelector() {
  const [range, setRange] = useState(getSharedRange);

  useEffect(() => subscribeSharedRange(() => setRange(getSharedRange())), []);

  const custom = isCustom(range);
  return (
    <div class="flex items-center gap-2 flex-wrap">
      <label class="text-gray text-xs" for="shared-range">Graphs</label>
      <select id="shared-range"
        value={custom ? 'custom' : range.preset}
        onChange={(event) => setSharedRange({ preset: event.target.value })}
        class="bg-gray-50 dark:bg-gray-700 border border-gray-300 dark:border-gray-600 text-gray-900 dark:text-white text-sm rounded-lg p-2 max-w-full">
        {RANGE_PRESETS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
        {custom && <option value="custom">{rangeLabel(range)}</option>}
      </select>
      {custom && (
        <button type="button" onClick={() => setSharedRange(DEFAULT_RANGE)}
          class="text-sm px-2.5 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 hover:border-[var(--accent-regular)]">
          Reset
        </button>
      )}
    </div>
  );
}
