// How long each step takes, by hand next to by machine, the way a cook would say it.
import { Section } from './Section'
import { Source } from './Source'
import { count, said, STEPS, total } from './steps'
import type { Assumptions, Config } from './types'

/** source = where a setting's value comes from */
export function StepTimes({ config, assumptions, qty, source }: {
  config: Config; assumptions: Assumptions; /** dumplings a day */ qty: number | null; source: (key: string) => string
}) {
  const value = (k: string) => (k === 'qty_per_day' ? qty : config[k] ?? assumptions[k]?.value ?? null) as number | null
  const prep = value('prep_hours_per_day')
  const added = (way: 'hand' | 'machine') => <Source tip="Each step's time, shared by the dumplings made in it, then added up.">{count(total(way, value), 'second')}</Source>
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
                    // a day's work is the same however many are made
                    <Source tip={[how, ...(t ? [t[0], per === 'day' ? null : t[2]] : []).filter((k) => k !== null).map(source)].join('\n')}>{said(per, t, value)}</Source>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">
        The cost pays <Source tip={source('prep_hours_per_day')}>{count(prep && prep * 60, 'min')}</Source> a day for dough, filling and cleanup, not rolling wrappers.
      </p>
      <small className="muted">
        Per dumpling: {added('hand')} by hand, {added('machine')} by machine, without rolling wrappers.
      </small>
    </Section>
  )
}
