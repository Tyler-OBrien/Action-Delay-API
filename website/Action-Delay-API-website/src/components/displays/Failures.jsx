import { useFailures } from '../../lib/failures';
import { percent, successOf } from '../../lib/places';
import { rangeWords } from '../../lib/timeRange';
import { useSharedRange } from '../../lib/jobInsights';
import { usePlaces } from '../../lib/usePlaces';
import './displays.css';

const SHOWN = 6;
const two = (n) => String(n).padStart(2, '0');
function clock(ms) {
  const d = new Date(ms), time = `${two(d.getHours())}:${two(d.getMinutes())}`;
  if (Date.now() - ms > 300 * 86_400_000) return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  return d.toDateString() === new Date().toDateString() ? time : `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} ${time}`;
}

/**
 * What went wrong, how often, and when it last did.
 * @param {{ jobName: string, kind: import('../../lib/places').JobKind, initial?: import('../../lib/places').PlaceTime[] | null }} props
 */
export default function Failures({ jobName, kind, initial = null }) {
  const failures = useFailures(jobName, kind);
  const { places } = usePlaces(kind === 'job' ? null : jobName, kind, initial);
  const range = rangeWords(useSharedRange());
  const success = successOf(places ?? []);
  const noun = kind === 'job' ? 'run' : 'request';
  return (
    <section class="surface failures" aria-label="Failures" aria-busy={failures === undefined}>
      <h2>{success ? `${percent(success.share)} of requests worked` : failures?.total ? `${failures.total} failed ${noun}${failures.total === 1 ? '' : 's'}` : 'Failures'}</h2>
      <p class="text-gray">{failures === undefined ? 'Loading…' : failures === null ? 'The errors didn’t load. Reload the page to try again.' : failures.total ? `What went wrong, ${range}.` : `No failed ${noun}s, ${range}.`}</p>
      {failures?.kinds.length > 0 && (
        <table>
          <thead><tr><th scope="col">Error</th><th scope="col">Times</th><th scope="col">Last</th></tr></thead>
          <tbody>
            {failures.kinds.slice(0, SHOWN).map((f) => (
              <tr key={f.text}><td title={f.raw}>{f.text}</td><td>{f.count.toLocaleString('en-US')}</td><td class="text-gray">{clock(f.last)}</td></tr>
            ))}
          </tbody>
        </table>
      )}
      {failures?.kinds.length > SHOWN && <p class="text-gray">and {failures.kinds.length - SHOWN} rarer kinds</p>}
    </section>
  );
}
