import { useEffect, useState } from 'preact/hooks';
import { DIGEST_AREAS, STATUSES } from '../lib/siteDigest';

// /digest: the page shell renders at once and this loads the summary into it, since a summary
// that isn't in the edge cache takes a few seconds to gather and write.

const TONE = {
  'Healthy': 'bg-[var(--status-good-bg)] text-[var(--status-good)]',
  'Mostly healthy': 'bg-[var(--status-elevated-bg)] text-[var(--status-elevated)]',
  'Potential issues': 'bg-[var(--status-bad-bg)] text-[var(--status-bad)]',
};
const CHIP = 'inline-block rounded-md px-2 py-0.5 text-sm font-semibold';
const pulse = 'bg-[var(--surface-bg-hover)] animate-pulse rounded';
const signed = (n) => `${n > 0 ? '+' : ''}${n}%`;
const AreaName = ({ a, class: cls = '' }) => (a.href ? <a href={a.href} class={cls}>{a.label}</a> : <span class={cls}>{a.label}</span>);

function DelayFigures({ area, part }) {
  return (
    <section class="surface p-4" aria-label={area.label}>
      <h3 class="text-base font-semibold m-0 mb-2"><AreaName a={area} /></h3>
      {!part ? <p class="m-0 text-sm text-gray">Unavailable.</p> : (
        <>
          <p class="m-0 text-sm">
            {part.jobsMeasured} jobs{part.fleetTypical && ` · fleet typical ${part.fleetTypical}, p90 ${part.fleetP90 ?? '?'}`}
            {' · '}{part.activeIncidents ? `${part.activeIncidents.length} active incidents, ${part.incidentsEndedInLast24Hours.length} ended in the last 24 hours` : 'incidents unavailable'}
          </p>
          <ul class="m-0 mt-2 pl-5 text-sm">
            {(part.activeIncidents ?? []).map((i) => <li class="text-[var(--status-bad)]">Incident: {i.target} since {i.started}{i.value && ` (${i.value}, threshold ${i.threshold})`}</li>)}
            {(part.incidentsEndedInLast24Hours ?? []).map((i) => <li>Ended incident: {i.target}, {i.started} to {i.ended}</li>)}
            {part.standouts.map((s) => (
              <li>
                <span class="font-semibold">{s.job}</span>: typical {s.typicalLast24Hours}, usually {s.usualPrevious6Days ?? '?'}
                {s.changePercent != null && ` (${signed(s.changePercent)})`}, p90 {s.p90Last24Hours ?? '?'}
                {s.apiErrorsIn24Hours && `, ${s.apiErrorsIn24Hours} API errors`}
                {s.latestRun && <span class="text-[var(--status-bad)]"> · latest run {s.latestRun}</span>}
                {s.runInProgress && <span class="text-[var(--status-bad)]"> · run in progress {s.runInProgress}</span>}
                {s.measures && s.measures !== 'propagation delay' && <span class="text-gray"> · not a propagation job</span>}
              </li>
            ))}
          </ul>
          {!part.standouts.length && <p class="m-0 mt-2 text-sm text-gray">No job stands out.</p>}
        </>
      )}
    </section>
  );
}

function RoutingFigures({ routing }) {
  return (
    <section class="surface p-4" aria-label="Routing">
      <h3 class="text-base font-semibold m-0 mb-2"><a href="/routing?live">Routing</a></h3>
      {!routing ? <p class="m-0 text-sm text-gray">Unavailable.</p> : (
        <>
          <div class="overflow-x-auto">
            <table class="text-sm w-full">
              <thead>
                <tr class="text-left text-gray">
                  <th class="pr-4 py-1">Last {routing.rightNow.minutes} min</th><th class="pr-4">North America abroad</th><th class="pr-4">Europe abroad</th><th class="pr-4">Elsewhere abroad</th><th class="pr-4">Unusual</th><th>As usual</th>
                </tr>
              </thead>
              <tbody>
                {routing.rightNow.plans.map((plan) => (
                  <tr class="border-t border-gray-100 dark:border-gray-800">
                    <td class="pr-4 py-1 font-semibold">{plan.plan}</td>
                    {['northAmerica', 'europe', 'elsewhere'].map((r) => (
                      <td class="pr-4 tabular-nums">
                        {plan.regions[r].percentAbroad}%
                        {plan.regions[r].usualPercentAbroad != null && <span class="text-gray"> · usually {plan.regions[r].usualPercentAbroad}%</span>}
                        {plan.regions[r].verdict !== 'normal' && <span class="text-[var(--status-bad)]"> · {plan.regions[r].verdict}</span>}
                      </td>
                    ))}
                    <td class="pr-4 tabular-nums">{plan.unusualCount}</td>
                    <td class="tabular-nums">{plan.abroadAsUsualCount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul class="m-0 mt-2 pl-5 text-sm">
            {routing.rightNow.plans.flatMap((plan) => [
              ...plan.unusual.map((u) => (
                <li>
                  <span class="font-semibold">{plan.plan}</span> · {u.location}: {u.percentAbroad}% abroad{u.usualPercentAbroad != null && `, usually ${u.usualPercentAbroad}%`}
                  {u.servedFrom && `, served from ${u.servedFrom}`}{u.addedMs != null && `, +${u.addedMs} ms`} · {u.duration}
                </li>
              )),
              ...plan.probesFailing.map((f) => <li><span class="font-semibold">{plan.plan}</span> · {f.location}: {f.percentOfProbes}% of probes failing or with no known PoP</li>),
            ])}
          </ul>
        </>
      )}
    </section>
  );
}

function ListFigures({ areas, parts }) {
  return (
    <section class="surface p-4" aria-label="Workers AI and Cloudflare performance">
      <h3 class="text-base font-semibold m-0 mb-2">Workers AI and Cloudflare performance</h3>
      {areas.map((a) => {
        const part = parts[a.key];
        return (
          <p class="m-0 mb-1 text-sm">
            <AreaName a={a} class="font-semibold" />:{' '}
            {!part ? <span class="text-gray">unavailable</span> : (
              <>
                {part.measured} measured · {part.slowerThanUsualCount} slower than usual
                {part.slowerThanUsual.length > 0 && ` (${part.slowerThanUsual.map((s) => `${s.name} ${s.typical}, usually ${s.usual}, ${signed(s.changePercent)}`).join('; ')})`}
                {' · '}{part.withErrorsCount} with errors
                {part.mostErrors.length > 0 && ` (${part.mostErrors.map((e) => `${e.name} ${e.errorsIn24Hours}`).join('; ')})`}
              </>
            )}
          </p>
        );
      })}
    </section>
  );
}

export default function Digest() {
  // undefined while loading; { error } when the request itself failed.
  const [digest, setDigest] = useState(undefined);
  useEffect(() => {
    let alive = true;
    fetch('/api/digest')
      .then((r) => r.json())
      .then((body) => { if (alive) setDigest(body); })
      .catch((err) => { if (alive) setDigest({ error: err instanceof Error ? err.message : 'failed' }); });
    return () => { alive = false; };
  }, []);

  if (digest === undefined) {
    return (
      <section class="surface p-4" aria-label="Summary" aria-busy="true">
        <p class="m-0 mb-4 flex items-center gap-3"><span class={`h-7 w-32 ${pulse}`} /><span class={`h-6 w-2/3 ${pulse}`} /></p>
        {[0, 1, 2].map((i) => <div key={i} class={`h-5 my-2 ${pulse}`} style={{ width: `${85 - i * 15}%` }} />)}
        <p class="m-0 mt-3 text-xs text-gray">Gathering the current figures and writing the summary. This takes a few seconds when it hasn't been asked for recently.</p>
      </section>
    );
  }
  const facts = digest?.facts;
  if (!facts) return <p class="surface p-4 m-0 text-gray">No summary right now{digest?.error ? `: ${digest.error}` : '.'}</p>;

  const lines = digest.lines ?? {};
  const parts = { cloudflareDelay: facts.cloudflareDelay, routing: facts.routing, ...(facts.secondary ?? {}) };
  const areas = DIGEST_AREAS.map((a) => ({ ...a, status: parts[a.key]?.status, line: lines[a.key] }));
  // Worst first; Healthy areas share one line.
  const groups = [...STATUSES].reverse().map((status) => ({ status, areas: areas.filter((a) => a.status === status) })).filter((g) => g.areas.length);
  const missing = areas.filter((a) => !a.status);
  const delayAreas = DIGEST_AREAS.filter((a) => a.key.endsWith('Delay'));
  const [cloudflare, ...otherDelay] = delayAreas;
  const listAreas = DIGEST_AREAS.filter((a) => a.key === 'workersAi' || a.key === 'cloudflarePerformance');

  return (
    <>
      <section class="surface p-4" aria-label="Summary">
        <p class="m-0 mb-4 flex items-center gap-3 flex-wrap">
          <span class={`${CHIP} text-base ${TONE[facts.overall.status]}`}>{facts.overall.status}</span>
          <span class="text-lg font-semibold">{lines.overall ?? (digest.error ? `No written summary: ${digest.error}` : '')}</span>
        </p>

        {groups.map((g) => (
          <div class="mb-3" key={g.status}>
            <h2 class="m-0 mb-1"><span class={`${CHIP} ${TONE[g.status]}`}>{g.status}</span></h2>
            {g.status === 'Healthy'
              ? <p class="m-0 text-sm">{g.areas.map((a, i) => <>{i > 0 && ' · '}<AreaName a={a} /></>)}<span class="text-gray"> · nothing stands out</span></p>
              : (
                <ul class="m-0 pl-5">
                  {g.areas.map((a) => <li class="mb-1" key={a.key}><AreaName a={a} class="font-semibold" />: {a.line ?? 'see the figures below.'}</li>)}
                </ul>
              )}
          </div>
        ))}
        {missing.length > 0 && <p class="m-0 mb-3 text-sm text-gray">No data: {missing.map((a) => a.label).join(', ')}</p>}

        {digest.unverifiedNumbers?.length > 0 && (
          <p class="m-0 mb-3 text-sm text-[var(--status-bad)]">
            Check before trusting: these numbers in the text aren't in the data it was given: {digest.unverifiedNumbers.join(', ')}
          </p>
        )}
        <p class="m-0 text-xs text-gray">
          Categories are computed from the data; the sentences are written by {digest.model} from the figures below. {facts.generated}, regenerated at most every 5 minutes.
        </p>
      </section>

      <details>
        <summary class="surface p-4 cursor-pointer font-semibold">Figures behind this</summary>
        <div class="stack gap-4 mt-3">
          <DelayFigures area={cloudflare} part={parts[cloudflare.key]} />
          <RoutingFigures routing={facts.routing} />
          {otherDelay.map((a) => <DelayFigures key={a.key} area={a} part={parts[a.key]} />)}
          <ListFigures areas={listAreas} parts={parts} />
          <details>
            <summary class="cursor-pointer text-sm text-gray">Exact input (JSON)</summary>
            <pre class="surface p-4 mt-3 text-xs overflow-x-auto">{JSON.stringify(facts, null, 2)}</pre>
          </details>
        </div>
      </details>
    </>
  );
}
