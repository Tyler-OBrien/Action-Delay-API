/**
 * The one colour language on /routing: was a request served on the probe location's own
 * continent, or rerouted to another one? (A slower city at home isn't counted as rerouted.)
 * Shared by the plan bars, the location grid and the live strips.
 */
export const ROUTING_COLOURS = {
  home: 'var(--status-good)',
  other: 'var(--status-bad)',
};

const ITEMS = [
  ['home', 'Home continent', 'Served on the probe location\'s own continent'],
  ['other', 'Another continent', 'Rerouted to a different continent'],
];

export default function RoutingLegend({ class: cls = '' }) {
  return (
    <span class={`flex items-center gap-3 flex-wrap text-xs ${cls}`}>
      {ITEMS.map(([k, label, title]) => (
        <span key={k} class="flex items-center gap-1" title={title}>
          <span class="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: ROUTING_COLOURS[k] }} />{label}
        </span>
      ))}
    </span>
  );
}
