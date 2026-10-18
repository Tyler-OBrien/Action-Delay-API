// Small presentational pieces shared by the listing-page overview.
import { formatValue } from "../../lib/compare/scale";

export const fmt = (ms) => formatValue(ms, "ms");

/** Inline SVG sparkline over plain numbers. No axes: shape only. */
export function MiniSpark({ values, width = 84, height = 22, color = "var(--accent-regular)", label }) {
  const ys = (values ?? []).filter(Number.isFinite);
  if (ys.length < 2) return <span class="text-gray text-xs">—</span>;
  const min = Math.min(...ys), max = Math.max(...ys), span = max - min || 1;
  const pts = ys.map((y, i) => `${((i / (ys.length - 1)) * width).toFixed(1)},${(height - 2 - ((y - min) / span) * (height - 4)).toFixed(1)}`);
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label ?? "7-day trend"} class="block">
      <polyline points={pts.join(" ")} fill="none" stroke={color} stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" />
    </svg>
  );
}

/**
 * Change of the last day against the six before it. Every metric here is
 * lower-is-better, so up is bad. Moves under 10% are noise for these series.
 */
export function Trend({ percent, compact = false }) {
  if (percent == null || !Number.isFinite(percent)) return <span class="text-gray text-xs">—</span>;
  const flat = Math.abs(percent) < 10;
  const color = flat ? "text-gray" : percent > 0 ? "text-[var(--status-bad)]" : "text-[var(--status-good)]";
  const arrow = flat ? "→" : percent > 0 ? "▲" : "▼";
  const text = `${percent > 0 ? "+" : ""}${Math.abs(percent) >= 100 ? percent.toFixed(0) : percent.toFixed(1)}%`;
  return (
    <span class={`${color} text-xs font-medium tabular-nums whitespace-nowrap`} title="Last 24h against the previous 6 days">
      {arrow} {compact ? text : `${text} vs 6d`}
    </span>
  );
}

// Literal class names so Tailwind's content scan can see them. Building the
// class from a template string emits an invalid rule that breaks CSS minify.
const TONE_CLASS = {
  good: "text-[var(--status-good)]",
  elevated: "text-[var(--status-elevated)]",
  bad: "text-[var(--status-bad)]",
};

export function Tile({ label, value, sub, children, tone }) {
  const toneClass = TONE_CLASS[tone] ?? "";
  return (
    <div class="surface p-4 flex flex-col gap-1 min-w-0">
      <div class="text-gray text-xs uppercase tracking-wide">{label}</div>
      <div class={`text-2xl font-bold tabular-nums leading-tight break-words ${toneClass}`}>{value}</div>
      {sub && <div class="text-gray text-xs break-words">{sub}</div>}
      {children}
    </div>
  );
}

export function StatusCounts({ counts, noun }) {
  const items = [
    ["good", "Healthy", counts.good],
    ["elevated", "Elevated", counts.elevated],
    ["bad", "Erroring", counts.bad],
  ];
  return (
    <div class="surface p-4 flex flex-col gap-2 min-w-0 flex-1">
      <div class="text-gray text-xs uppercase tracking-wide">{noun} status now</div>
      <div class="flex gap-4 flex-wrap grow items-center">
        {items.map(([tone, label, n]) => (
          <div key={tone} class="flex items-baseline gap-1.5">
            <span class={`w-2.5 h-2.5 rounded-full self-center ${tone === "good" ? "bg-green-500" : tone === "elevated" ? "bg-amber-500" : "bg-red-500"}`}></span>
            <span class="text-2xl font-bold tabular-nums">{n}</span>
            <span class="text-gray text-xs">{label}</span>
          </div>
        ))}
      </div>
    </div>
  );
}


const pad2 = (h) => String(h).padStart(2, "0");

/**
 * Fleet median by hour of day, shifted from UTC into the viewer's time zone.
 * Darker cells are slower hours. Half-hour zones round to the nearest hour.
 */
export function TimeOfDay({ hours, title }) {
  if (!Array.isArray(hours) || hours.length !== 24) return null;
  const offset = Math.round(-new Date().getTimezoneOffset() / 60);
  const local = Array.from({ length: 24 }, (_, h) => hours[(((h - offset) % 24) + 24) % 24]);
  const known = local.map((v, h) => [h, v]).filter(([, v]) => Number.isFinite(v));
  if (known.length < 12) return null;
  const min = Math.min(...known.map(([, v]) => v)), max = Math.max(...known.map(([, v]) => v));
  const span = max - min || 1;
  const [fastH, fastV] = known.reduce((a, b) => (b[1] < a[1] ? b : a));
  const [slowH, slowV] = known.reduce((a, b) => (b[1] > a[1] ? b : a));
  return (
    <section class="surface p-4" aria-label={title}>
      <div class="flex items-baseline justify-between gap-2 flex-wrap mb-3">
        <h2 class="font-semibold text-lg">{title}</h2>
        <span class="text-gray text-xs">Last 7 days · your time</span>
      </div>
      <div class="grid gap-0.5" style={{ gridTemplateColumns: "repeat(24, minmax(0, 1fr))" }} role="img"
        aria-label={`Fastest around ${pad2(fastH)}:00 (${fmt(fastV)}), slowest around ${pad2(slowH)}:00 (${fmt(slowV)})`}>
        {local.map((v, h) => (
          <div key={h} title={`${pad2(h)}:00 · ${fmt(v)}`}
            class={`h-8 rounded-sm ${Number.isFinite(v) ? "bg-[var(--accent-regular)] dark:bg-[var(--accent-dark)]" : "bg-[var(--surface-bg-hover)]"}`}
            style={Number.isFinite(v) ? { opacity: (0.2 + 0.8 * (v - min) / span).toFixed(2) } : undefined} />
        ))}
      </div>
      <div class="grid text-[10px] text-gray tabular-nums mt-1" style={{ gridTemplateColumns: "repeat(24, minmax(0, 1fr))" }} aria-hidden="true">
        {local.map((_, h) => <span key={h}>{h % 6 === 0 || h === 23 ? pad2(h) : ""}</span>)}
      </div>
      <p class="text-sm mt-2">
        Fastest around <strong>{pad2(fastH)}:00</strong> ({fmt(fastV)}) · Slowest around <strong>{pad2(slowH)}:00</strong> ({fmt(slowV)})
      </p>
    </section>
  );
}
