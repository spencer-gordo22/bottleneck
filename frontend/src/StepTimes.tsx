// Where the time in one dumpling goes: seconds for each step, folding by hand next to folding with the machine.
import { Section } from './Section'
import { Source } from './Source'
import { PREP, share, stepTimes, type Time } from './steps'
import type { Assumptions, Config } from './types'

const show = (seconds: number) => `${seconds.toLocaleString('en-US', { maximumSignificantDigits: 3 })} s`

/** source = where a setting's value comes from */
export function StepTimes({ config, assumptions, qty, source }: {
  config: Config; assumptions: Assumptions; /** dumplings a day */ qty: number | null; source: (key: string) => string
}) {
  const value = (k: string) => (k === 'qty_per_day' ? qty : config[k] ?? assumptions[k]?.value ?? null) as number | null
  const steps = stepTimes(value)
  const longest = Math.max(...steps.flatMap(({ hand, machine }) => [hand, machine].map((t) => (t === 'none' ? 0 : t.seconds ?? 0))))
  const prep = share(PREP, value)
  const cell = (t: Time | 'none', how: string) => {
    if (t === 'none') return <span className="muted">none</span>
    const { seconds, from, slowest } = t
    const sources = from.map((k) => `\n${source(k)}`).join('')
    if (seconds === null) return <Source tip={how + sources}>not modeled</Source>
    return (
      <>
        <Source tip={`${show(seconds)} a dumpling. ${how}${sources}`}>{show(seconds)}</Source>
        <div className="bar" aria-hidden="true"><div style={{ width: `${(seconds / longest) * 100}%` }} /></div>
        {slowest && <small>slowest timed</small>}
      </>
    )
  }
  return (
    <Section id="time" title="Time to make one dumpling" about="Seconds of work or machine time for each dumpling, not how long one waits. Slowest: of the steps with a time.">
      <table className="times">
        <thead>
          <tr>
            <th>Step</th>
            <th>Hand</th>
            <th>Machine</th>
          </tr>
        </thead>
        <tbody>
          {steps.map(({ name, how, hand, machine }) => (
            <tr key={name}>
              <td>{name}</td>
              {[hand, machine].map((t, i) => <td key={i} className={t !== 'none' && t.slowest ? 'slowest' : undefined}>{cell(t, how)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      {prep !== null && (
        <p className="muted">
          Prep time in the cost: <Source tip={`Dough, filling and cleanup together, shared by the day's dumplings. The cost pays the same hours however many you make.\n${source('prep_hours_per_day')}\n${source('qty_per_day')}`}>{show(prep)}</Source> a dumpling, for dough, filling and cleanup. Rolling wrappers isn&apos;t in it.
        </p>
      )}
    </Section>
  )
}
