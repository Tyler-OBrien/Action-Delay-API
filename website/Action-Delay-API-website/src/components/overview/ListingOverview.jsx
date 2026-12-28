import { useEffect, useMemo, useState } from "react";
import { toRow } from "../../lib/overviewRows";
import { PROVIDER } from "../../lib/provider";
import { cronLate, jobDuration } from "../../lib/duration";
import { MiniSpark, StatusCounts, TimeOfDay, Tile, Trend, fmt } from "./parts";

// Summary, time-of-day strip and sortable leaderboard for /delay and /ai.
//
// The server renders the job rows (names, groups, current state) so the page is
// useful before this fetch lands; /api/overview adds the 24h/7d statistics.
// If that call fails the cards below are untouched, so the page degrades to
// what it was before this existed.
//
// Props:
//   kind         "delay" | "ai"
//   rows         OverviewRow[] from lib/overviewRows (server-built)
//   groups       group names in display order, for the filter chips
//   facts        [{label, value, sub?}] extra server-known tiles
//   defaultView  "table" | "cards"
//   metricNote   short qualifier for the latency numbers
//   children     the page's filter input (static slot)
//
// The cards stay server-rendered in the page; the view toggle only flips
// <html data-listing-view>, which the page's CSS uses to hide them.

const VIEW_KEY = (kind) => `adp:listing-view:${kind}`;

function readView(kind, fallback) {
  try {
    const v = localStorage.getItem(VIEW_KEY(kind));
    return v === "table" || v === "cards" ? v : fallback;
  } catch {
    return fallback;
  }
}

function applyView(kind, view) {
  document.documentElement.dataset.listingView = view;
  try {
    localStorage.setItem(VIEW_KEY(kind), view);
  } catch {}
}

const COLUMNS = {
  delay: [
    { key: "current", label: "Latest", title: "Most recent completed run, or elapsed time of a run in progress" },
    { key: "median", label: "Median", title: "Typical over the last 24h" },
    { key: "p90", label: "p90", title: "Typical 90th percentile over the last 24h" },
    { key: "p99", label: "p99", title: "Typical 99th percentile over the last 24h" },
    { key: "spark", label: "7 days", sortable: false },
    { key: "trend", label: "Trend", title: "Last 24h against the previous 6 days" },
    { key: "errors", label: "API errors", title: `${PROVIDER} API errors in the last 24h` },
  ],
  ai: [
    { key: "median", label: "Median", title: "Typical over the last 24h" },
    { key: "p90", label: "p90", title: "Typical 90th percentile over the last 24h" },
    { key: "p99", label: "p99", title: "Typical 99th percentile over the last 24h" },
    { key: "tail", label: "Tail", title: "p99 ÷ median — how much slower the worst 1% is. Lower is more consistent" },
    { key: "spark", label: "7 days", sortable: false },
    { key: "trend", label: "Trend", title: "Last 24h against the previous 6 days" },
    { key: "errors", label: "Errors", title: "Errors in the last 24h" },
  ],
};

function sortValue(row, stat, key) {
  const time = (ms) => (row.id === "cron" && ms != null ? cronLate(ms) : ms);
  switch (key) {
    case "name": return row.name.toLowerCase();
    case "current": return row.state === "error" ? Infinity : time(row.currentMs);
    case "median": return time(stat?.median);
    case "p90": return time(stat?.p90);
    case "p99": return time(stat?.p99);
    case "tail": return stat?.median ? (stat.p99 ?? NaN) / stat.median : null;
    case "trend": return stat?.trendPercent;
    case "errors": return stat?.errors24h;
    case "health": return { bad: 0, elevated: 1, good: 2 }[row.health];
    default: return null;
  }
}

function compare(a, b, dir) {
  const missing = (v) => v == null || (typeof v === "number" && !Number.isFinite(v) && v !== Infinity);
  if (missing(a) && missing(b)) return 0;
  if (missing(a)) return 1; // missing values always sink, whichever direction
  if (missing(b)) return -1;
  const c = typeof a === "string" ? a.localeCompare(b) : a - b;
  return dir === "asc" ? c : -c;
}

function useJobFilter() {
  const [q, setQ] = useState("");
  useEffect(() => {
    const input = document.getElementById("job-filter");
    if (!input) return;
    const on = () => setQ(input.value.trim().toLowerCase());
    on();
    input.addEventListener("input", on);
    return () => input.removeEventListener("input", on);
  }, []);
  return q;
}

/** Rows kept current by the page's SignalR script (see signalr-delay-code.js). */
function useLiveRows(initial) {
  const [rows, setRows] = useState(initial);
  useEffect(() => {
    const on = (e) => {
      const job = e.detail;
      if (!job?.internalJobName) return;
      setRows((prev) => prev.map((r) => {
        if (r.id !== job.internalJobName) return r;
        const { health, currentMs, state } = toRow(job, r.group, "", r.incident, r.pooled);
        return { ...r, health, currentMs, state };
      }));
    };
    window.addEventListener("adp:job-update", on);
    return () => window.removeEventListener("adp:job-update", on);
  }, []);
  return rows;
}

function CurrentCell({ row }) {
  if (row.state === "error") return <span class="text-[var(--status-bad)] font-medium">Error</span>;
  if (row.currentMs == null) return <span class="text-gray">—</span>;
  return (
    <span class={row.state === "running" ? "text-[var(--status-elevated)]" : ""}>
      {jobDuration(row.id, row.currentMs)}
      {row.state === "running" && <span class="block text-[10px] uppercase tracking-wide">in progress</span>}
    </span>
  );
}

function Leaderboard({ kind, rows, stats, groups, loading, metricNote }) {
  const q = useJobFilter();
  const [group, setGroup] = useState(null);
  const [sort, setSort] = useState({ key: "median", dir: "asc" });
  const cols = COLUMNS[kind];

  const visible = useMemo(() => {
    const list = rows.filter((r) =>
      (!group || r.group === group) && (!q || r.id.toLowerCase().includes(q) || r.name.toLowerCase().includes(q)));
    return list.sort((a, b) => compare(sortValue(a, stats?.[a.id], sort.key), sortValue(b, stats?.[b.id], sort.key), sort.dir)
      || a.name.localeCompare(b.name));
  }, [rows, stats, q, group, sort]);

  const header = (key, label, title, sortable = true) => {
    const active = sort.key === key;
    const aria = active ? (sort.dir === "asc" ? "ascending" : "descending") : "none";
    return (
      <th key={key} scope="col" aria-sort={sortable ? aria : undefined}
        class={`font-medium py-2 px-2 whitespace-nowrap ${key === "name" ? "text-left" : "text-right"}`}>
        {sortable ? (
          <button type="button" title={title} class={`uppercase ${active ? "text-[var(--link-color)]" : ""}`}
            onClick={() => setSort((s) => ({ key, dir: s.key === key && s.dir === "asc" ? "desc" : key === "errors" || key === "trend" ? "desc" : "asc" }))}>
            {label}{active ? (sort.dir === "asc" ? " ↑" : " ↓") : ""}
          </button>
        ) : <span class="uppercase" title={title}>{label}</span>}
      </th>
    );
  };

  const cell = (row, stat, key) => {
    const muted = loading ? "animate-pulse text-gray" : "";
    switch (key) {
      case "current": return <CurrentCell row={row} />;
      case "median": return <span class={`font-semibold ${muted}`}>{loading ? "…" : jobDuration(row.id, stat?.median)}</span>;
      case "p90": return <span class={muted}>{loading ? "…" : jobDuration(row.id, stat?.p90)}</span>;
      case "p99": return <span class={muted}>{loading ? "…" : jobDuration(row.id, stat?.p99)}</span>;
      case "tail": {
        const t = sortValue(row, stat, "tail");
        return Number.isFinite(t) ? <span class={t >= 3 ? "text-[var(--status-elevated)]" : ""}>{t.toFixed(1)}×</span> : <span class="text-gray">—</span>;
      }
      case "spark": return <span class="inline-block align-middle"><MiniSpark values={stat?.spark} label={`${row.name} over 7 days`} /></span>;
      case "trend": return <Trend percent={stat?.trendPercent} compact />;
      case "errors": {
        const n = stat?.errors24h;
        if (n == null) return <span class="text-gray">{loading ? "…" : "—"}</span>;
        return <span class={n > 0 ? "text-[var(--status-bad)] font-medium" : "text-gray"}>{n.toLocaleString()}</span>;
      }
    }
  };

  return (
    <section class="surface p-4 flex flex-col gap-3" aria-label="Leaderboard">
      <div class="flex items-baseline justify-between gap-2 flex-wrap">
        <h2 class="font-semibold text-lg">{kind === "ai" ? "Models" : "Jobs"} <span class="text-gray text-sm tabular-nums">({visible.length})</span></h2>
        <span class="text-gray text-xs">Last 24h{metricNote ? ` · ${metricNote}` : ""} · click a column to sort</span>
      </div>
      {groups.length > 1 && (
        <div class="flex gap-2 overflow-x-auto pb-1 -mx-1 px-1" role="group" aria-label="Filter by group">
          {[null, ...groups].map((g) => (
            <button key={g ?? "all"} type="button" aria-pressed={group === g} onClick={() => setGroup(g)}
              class={`shrink-0 text-xs px-3 py-1 rounded-full border transition-colors ${group === g
                ? "bg-[var(--accent-regular)] border-[var(--accent-regular)] text-white"
                : "border-gray-300 dark:border-gray-600 hover:border-[var(--accent-regular)]"}`}>
              {g ?? "All"}
            </button>
          ))}
        </div>
      )}
      <div class="overflow-x-auto -mx-4 px-4">
        <table class="w-full text-sm">
          <thead>
            <tr class="text-gray text-xs border-b border-gray-200 dark:border-gray-700">
              {header("health", "", "Status now")}
              {header("name", kind === "ai" ? "Model" : "Job", "Name")}
              {cols.map((c) => header(c.key, c.label, c.title, c.sortable !== false))}
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => {
              const stat = stats?.[row.id];
              return (
                <tr key={row.id} class="border-b border-gray-100 dark:border-gray-800 hover:bg-gray-50 dark:hover:bg-gray-800/50">
                  <td class="py-2 px-2 w-4">
                    <span class={`block w-2.5 h-2.5 rounded-full ${row.health === "good" ? "bg-green-500" : row.health === "elevated" ? "bg-amber-500" : "bg-red-500"}`} title={row.health}></span>
                  </td>
                  <td class="py-2 px-2 min-w-[10rem] max-w-[18rem]">
                    <a href={row.href} title={row.description ?? undefined} class="font-medium text-[var(--link-color)] hover:underline break-words">{row.name}</a>
                    <div class="text-gray text-xs truncate">
                      {row.group}
                      {!row.pooled && <span title="Measures something other than config propagation, so it is left out of the fleet numbers"> · not in fleet stats</span>}
                    </div>
                  </td>
                  {cols.map((c) => (
                    <td key={c.key} class="py-2 px-2 text-right tabular-nums whitespace-nowrap">{cell(row, stat, c.key)}</td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
        {visible.length === 0 && <div class="text-gray text-sm py-6 text-center">No matches.</div>}
      </div>
    </section>
  );
}

function highlights(rows, stats) {
  // Only pooled jobs compete: a logpush or cron swing is not a propagation story.
  const withStats = rows.filter((r) => r.pooled).map((r) => ({ r, s: stats?.[r.id] })).filter((x) => x.s?.median != null);
  const by = (fn) => withStats.filter((x) => Number.isFinite(fn(x.s))).sort((a, b) => fn(a.s) - fn(b.s));
  // Models span classifiers to LLMs, so "fastest" compares unlike things; the
  // tail ratio is unitless and flags instability whatever the task.
  const tails = by((s) => -(s.p99 ?? NaN) / s.median);
  const worstTail = tails[0] && (tails[0].s.p99 / tails[0].s.median) >= 2 ? tails[0] : null;
  const regressions = by((s) => -(s.trendPercent ?? NaN));
  const worst = regressions[0]?.s.trendPercent >= 10 ? regressions[0] : null;
  const improvements = by((s) => s.trendPercent ?? NaN);
  const best = improvements[0]?.s.trendPercent <= -10 ? improvements[0] : null;
  const erroring = withStats.filter((x) => x.s.errors24h > 0).length;
  return { worstTail, worst, best, erroring, measured: withStats.length };
}

/**
 * @param {{
 *   kind: "delay" | "ai",
 *   rows: import("../../lib/overviewRows").OverviewRow[],
 *   groups?: string[],
 *   facts?: { label: string, value: string | number, sub?: string }[],
 *   defaultView?: "table" | "cards",
 *   metricNote?: string,
 *   children?: any,
 * }} props
 */
export default function ListingOverview({ kind, rows: initialRows, groups = [], facts = [], defaultView = "cards", metricNote, children }) {
  const rows = useLiveRows(initialRows);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  // Start from the server's default and switch after mount: hydration keeps the
  // server markup's classes, so a different first render would leave the toggle
  // showing one view while the other is displayed. The page's inline script has
  // already applied the stored view to <html>, so the cards never flash.
  const [view, setView] = useState(defaultView);
  useEffect(() => setView(readView(kind, defaultView)), []);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/overview/${kind}`)
      .then(async (r) => {
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error || `HTTP ${r.status}`);
        return body;
      })
      .then((body) => !cancelled && setData(body))
      .catch((e) => {
        console.warn("overview unavailable:", e.message);
        if (!cancelled) setError(e.message);
      });
    return () => { cancelled = true; };
  }, [kind]);

  const counts = useMemo(() => rows.reduce((c, r) => ({ ...c, [r.health]: c[r.health] + 1 }), { good: 0, elevated: 0, bad: 0 }), [rows]);
  const stats = data?.jobs;
  const h = useMemo(() => highlights(rows, stats), [rows, stats]);
  const loading = !data && !error;
  const noun = kind === "ai" ? "Models" : "Jobs";
  const pooledCount = rows.filter((r) => r.pooled).length;
  const choose = (v) => { setView(v); applyView(kind, v); };
  const name = (x) => x ? <a href={x.r.href} class="hover:underline">{x.r.name}</a> : "—";

  return (
    <div class="stack gap-4">
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div class="sm:col-span-2 flex"><StatusCounts counts={counts} noun={noun} /></div>
        <Tile label={kind === "ai" ? "Median latency (24h)" : "Median propagation (24h)"}
          value={loading ? "…" : fmt(data?.fleet?.median)}
          sub={kind === "ai" ? `across all models${metricNote ? ` · ${metricNote}` : ""}` : `across ${pooledCount} propagation jobs`}>
          <div class="flex items-center justify-between gap-2 mt-1">
            <Trend percent={data?.fleet?.trendPercent} />
            <MiniSpark values={data?.fleet?.spark} label="Fleet median over 7 days" />
          </div>
        </Tile>
        <Tile label="p90 (24h)" value={loading ? "…" : fmt(data?.fleet?.p90)} sub="1 in 10 slower than this" />
        {kind === "ai" ? (
          <>
            <Tile label="Least consistent (p99 ÷ median)"
              value={loading ? "…" : h.worstTail ? `${(h.worstTail.s.p99 / h.worstTail.s.median).toFixed(1)}×` : "None"}
              tone={h.worstTail ? "elevated" : "good"} sub={h.worstTail ? name(h.worstTail) : "no model's p99 is 2× its median"} />
            <Tile label="Models with errors (24h)" value={loading ? "…" : `${h.erroring} / ${h.measured}`}
              tone={h.erroring > 0 ? "bad" : undefined} sub="at least one failed request" />
          </>
        ) : null}
        <Tile label="Biggest slowdown" value={loading ? "…" : h.worst ? `+${h.worst.s.trendPercent.toFixed(0)}%` : "None"}
          tone={h.worst ? "bad" : "good"} sub={h.worst ? name(h.worst) : "nothing up 10%+ vs last 6 days"} />
        <Tile label="Most improved" value={loading ? "…" : h.best ? `${h.best.s.trendPercent.toFixed(0)}%` : "None"}
          tone={h.best ? "good" : undefined} sub={h.best ? name(h.best) : "nothing down 10%+ vs last 6 days"} />
        {facts.map((f) => <Tile key={f.label} label={f.label} value={f.value} sub={f.sub} />)}
      </div>

      {error && (
        <div class="text-sm text-gray surface px-4 py-3" role="status">
          Summary statistics are unavailable right now. Live status below is unaffected.
        </div>
      )}
      {data?.partial && <div class="text-xs text-gray" role="status">Some sections could not be loaded and are hidden.</div>}

      <TimeOfDay hours={data?.hourOfDay}
        title={kind === "ai" ? "Latency by time of day" : "Propagation by time of day"} />

      <div class="flex items-center justify-between gap-3 flex-wrap">
        {/* The page's #job-filter input, passed through as a static slot so the
            shared job-filter.js keeps working on the cards too. */}
        <div class="grow max-w-sm min-w-0">{children}</div>
        <div class="flex items-center gap-2" role="group" aria-label="View">
          <span class="text-gray text-sm">View:</span>
          {["table", "cards"].map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => choose(v)}
              class={`text-sm px-3 py-1 rounded-lg border ${view === v
                ? "bg-[var(--accent-regular)] border-[var(--accent-regular)] text-white"
                : "border-gray-300 dark:border-gray-600 hover:border-[var(--accent-regular)]"}`}>
              {v === "table" ? "Table" : "Cards"}
            </button>
          ))}
        </div>
      </div>

      {view === "table" && (
        <Leaderboard kind={kind} rows={rows} stats={stats} groups={groups} loading={loading} metricNote={metricNote} />
      )}
    </div>
  );
}
