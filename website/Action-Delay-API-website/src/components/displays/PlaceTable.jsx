import { formatDuration } from '../../lib/duration';
import { FEW, percent, placeShare, successOf } from '../../lib/places';
import { usePlaces } from '../../lib/usePlaces';
import './displays.css';

const COLUMNS = 3;
const tone = (share) => (share < 0.95 ? 'value-bad' : share < 0.99 ? 'value-elevated' : 'text-gray');

/** `places` in up to three tables next to each other. */
export function PlaceRows({ places }) {
  const columns = places.length < FEW ? 1 : COLUMNS, each = Math.ceil(places.length / columns);
  const success = successOf(places), showSuccess = success && success.share < 1;
  return (
    <div class="places-parts">
      {Array.from({ length: columns }, (_, i) => places.slice(i * each, (i + 1) * each)).map((part, i) => (
        <table key={i}>
          <thead>
            <tr>
              <th scope="col">Location</th>
              <th scope="col">Median</th>
              <th scope="col">p90</th>
              {showSuccess && <th scope="col">Worked</th>}
            </tr>
          </thead>
          <tbody>
            {part.map((p) => {
              const share = placeShare(p);
              return (
                <tr key={p.id}>
                  <td><a href={`/locations/${p.id}/`}>{p.city}</a>{p.city !== p.id && <span class="text-gray"> {p.id}</span>}</td>
                  <td>{formatDuration(p.median)}</td>
                  <td class="text-gray">{formatDuration(p.p90)}</td>
                  {showSuccess && <td class={share == null ? 'text-gray' : tone(share)}>{share == null ? '—' : percent(share)}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      ))}
    </div>
  );
}
export const p90Note = (kind) => `p90 is the time nine in ten ${kind === 'job' ? 'runs' : 'requests'} stay within.`;

/**
 * The exact figures of every location, slowest first. `mapped`: PlaceTimes is on the page too, and shows a short list itself.
 * @param {{ jobName: string, kind: import('../../lib/places').JobKind, initial?: import('../../lib/places').PlaceTime[] | null, mapped?: boolean }} props
 */
export default function PlaceTable({ jobName, kind, initial = null, mapped = false }) {
  const { places, label, loading } = usePlaces(jobName, kind, initial);
  if (!places?.length || (mapped && places.length < FEW)) return null;
  return (
    <section class="surface places" aria-label="Every location" aria-busy={loading}>
      <header>
        <h2>{places.length === 1 ? 'The location' : `All ${places.length} locations`}</h2>
        <p class="text-gray">{`Slowest first, ${label}. ${p90Note(kind)}`}{successOf(places)?.share === 1 && ' Every request worked.'}</p>
      </header>
      <PlaceRows places={places} />
    </section>
  );
}
