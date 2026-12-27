// How long each step takes, by hand next to by machine, the way a cook would say it.
import { Section } from './Section'
import { Source } from './Source'
import { whole } from './format'
import { count, prepMinutes, said, share, STEPS } from './steps'
import type { Assumptions, Config } from './types'

/** qty = dumplings a day, source = where a setting's value comes from */
export function StepTimes({ config, assumptions, qty, source }: {
  config: Config; assumptions: Assumptions; qty: number | null; source: (key: string) => string
}) {
  const value = (k: string) => (config[k] ?? assumptions[k]?.value ?? null) as number | null
  const prep = prepMinutes(value, qty)
  const minutes = (k: string) => <Source tip={source(k)}>{count(value(k), 'min')}</Source>
  const folding = (rate: string) => <Source tip={source(rate)}>{count(share([null, 3600, rate], value), 's')}</Source>
  return (
    <Section id="time" title="Time per step" about="How long each step takes you or the machine, not how long a dumpling waits.">
      <table className="times">
        <thead>
          <tr>
            <th>Step</th>
            <th>By hand</th>
            <th>By machine</th>
          </tr>
        </thead>
        <tbody>
          {STEPS.map(({ name, how, per, hand, machine }) => (
            <tr key={name}>
              <td>{name}</td>
              {(hand === machine ? [hand] : [hand, machine]).map((t, i, { length }) => (
                <td key={i} colSpan={3 - length}>
                  {t === 'none' ? <span className="muted">none</span> : (
                    <Source tip={[how, ...(t ? [t[0], t[2]] : []).filter((k) => k !== null).map(source)].join('\n')}>{said(per, t, value)}</Source>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {prep !== null && (
        <p className="muted">
          Paid prep at {whole(qty!)} a day: <Source tip={`The mixing and the cleanup together. A part batch counts for its share.\n${source('qty_per_day')}`}>{count(prep, 'min')}</Source>.
          {' '}Each batch of <Source tip={source('mix_batch_dumplings')}>{whole(value('mix_batch_dumplings')!)}</Source> takes {minutes('dough_mix_minutes')} for dough
          {' '}and {minutes('filling_mix_minutes')} for filling. Cleanup adds {minutes('prep_cleanup_minutes_per_day')} a day.
        </p>
      )}
      <p className="muted">Rolling wrappers by hand isn&apos;t timed, so hand folding looks a bit cheaper than it is.</p>
      <small className="muted">
        Folding one dumpling: {folding('fold_rate_per_hr')} by hand, {folding('machine_rate_per_hr')} by machine.
      </small>
    </Section>
  )
}
