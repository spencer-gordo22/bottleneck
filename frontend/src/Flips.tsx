// One line under the machine: what would have to change for another plan to win. Each part is a button that tries it.
import { Fragment } from 'react'
import { whole } from './format'
import type { Typed } from './plan'
import { Source } from './Source'
import type { Method, OptimizeResult } from './types'
import { INSTEAD, WAYS } from './words'

const NAMES = Object.fromEntries(WAYS) as Record<Method, string>

/** where the best plan changes. dumplings and speeds are whole here, and each button sets the nearest one the other plan
 *  really wins at; where the shop's own number comes from is on its box. the operator's part shows only when paying a folder's shortest shift is enough to change the plan */
export function Flips({ p, shift, onTry }: {
  p: OptimizeResult; /** a folder's shortest shift, in hours */ shift: number; onTry: (key: keyof Typed, value: string) => void
}) {
  const { operator_hours: hours, machine_rate_per_hr: rate, under_qty: under } = p.flips
  const parts: { to: Method; key: keyof Typed; value: number; text: string; why: string }[] = []
  const under1 = (value: number) => `under ${whole(value + 1)}` // the plan has changed at this value already, so it's under the next one
  if (rate !== null && rate >= 1) parts.push({ to: p.runner_up, key: 'machine_rate_per_hr', value: Math.floor(rate), text: `speed ${under1(Math.floor(rate))}/hr`,
    why: "A slower machine keeps its operator folding too long. Its speed is the vendor's claim, not tested." })
  if (hours !== null && hours < shift) parts.push({ to: p.runner_up, key: 'operator_min_shift_hours', value: shift, text: `operator on ${shift}-hr minimum`,
    why: `Paid at least ${shift} hours a day, the operator costs too much.` })
  if (under) parts.push({ to: under.to, key: 'qty_per_day', value: Math.ceil(under.qty) - 1, text: `${under1(Math.ceil(under.qty) - 1)}/day`,
    why: `With fewer dumplings to share the daily costs, ${INSTEAD[p.best]} costs too much.` })
  if (!parts.length) return null
  return (
    <p className="muted flips">
      {[...new Set(parts.map((x) => x.to))].map((to) => ( // another plan can win at a lower volume than the one that wins at a lower speed
        <Fragment key={to}>
          {NAMES[to]} wins if:{' '}
          {parts.filter((x) => x.to === to).map((x, i) => (
            <Fragment key={x.key}>{i > 0 && '\u00a0· '}<button className="source-of try" onClick={() => onTry(x.key, String(x.value))}>{x.text}</button></Fragment>
          ))}
          {'. '}
        </Fragment>
      ))}
      <Source label="Why these numbers" tip={['Press one to try it.', ...parts.map((x) => x.why)].join('\n')}>?</Source>
    </p>
  )
}
