// One line under the machine: what would have to change for another plan to win. Each part is a button that tries it.
import { Fragment } from 'react'
import { whole } from './format'
import type { Typed } from './plan'
import { Source } from './Source'
import type { Method, OptimizeResult } from './types'
import { INSTEAD, losingSpeed, under, WAYS } from './words'

const NAMES = Object.fromEntries(WAYS) as Record<Method, string>

/** where the cheapest plan changes. dumplings and speeds are whole here, and each button sets the nearest one the other plan
 *  really wins at; where the shop's own number comes from is on its box. the operator's part shows only when paying a folder's shortest shift is enough to change the plan */
export function Flips({ p, shift, onTry }: {
  p: OptimizeResult; /** a folder's shortest shift, in hours */ shift: number; onTry: (key: keyof Typed, value: string) => void
}) {
  const { operator_hours: hours, under_qty: fewer } = p.flips
  const speed = losingSpeed(p)
  const parts: { to: Method; key: keyof Typed; value: number; text: string; why: string }[] = []
  if (speed !== null) parts.push({ to: p.runner_up, key: 'machine_rate_per_hr', value: speed, text: `speed ${under(speed)}/hr`,
    why: "A slower machine keeps its operator folding too long. Its speed is the vendor's claim, not tested." })
  if (hours !== null && hours < shift) parts.push({ to: p.runner_up, key: 'operator_min_shift_hours', value: shift, text: `operator on ${shift}-hr minimum`,
    why: `Paid at least ${shift} hours a day, the operator costs too much.` })
  if (fewer) parts.push({ to: fewer.to, key: 'qty_per_day', value: Math.ceil(fewer.qty) - 1, text: `under ${whole(fewer.qty)}/day`, // rounded like the break-even everywhere else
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
