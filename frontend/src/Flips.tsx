// One line under the costs: what would have to change for another plan to win.
import { Fragment } from 'react'
import { whole } from './format'
import { Source } from './Source'
import type { OptimizeResult } from './types'
import { INSTEAD } from './words'

const digits = (n: number, most: number) => n.toLocaleString('en-US', { maximumFractionDigits: most })

/** where the best plan changes. every number is rounded to the side where what it says is true: hours up, speed down.
 *  dumplings are whole, so "under" the nearest one is true too, and it's the break-even the rest of the page shows.
 *  more hours than a day has take a second person, so they aren't offered */
export function Flips({ p, wage, from }: { p: OptimizeResult; wage: number; from: (key: string) => string }) {
  const { operator_hours: hours, machine_rate_per_hr: rate, under_qty: under } = p.flips
  if (hours === null && !under) return null
  const to = INSTEAD[hours === null ? under!.to : p.runner_up]
  const { folding, prep } = p.breakdown.machine
  const below = under && (
    <Source tip={`At about ${digits(under.qty, 1)} dumplings a day, ${INSTEAD[under.to]} and ${INSTEAD[p.best]} cost the same. Just under that, ${INSTEAD[under.to]} is the best plan. ` +
      `With fewer dumplings, each one carries more of the costs that are the same every day, like the extra kitchen and the machine's setup.\n${from('qty_per_day')}`}>
      under {whole(under.qty)}/day
    </Source>
  )
  const apart = hours !== null && under !== null && under.to !== p.runner_up // another plan wins there
  const ifs = [
    hours !== null && hours <= 24 && (
      <Source tip={`At ${whole(p.qty_per_day)} dumplings a day the operator is paid ${digits(((folding + prep) * p.qty_per_day) / wage, 2)} hours a day now, for prep, setup and cleaning, and folding. ` +
        `At about ${digits(hours, 2)} the machine costs the same as ${to}. Past that, ${to} is the best plan.\n` +
        ['prep_hours_per_day', 'machine_setup_clean_hours_per_day', 'operator_min_shift_hours', 'wage_hr'].map(from).join('\n')}>
        operator ≥ {digits(Math.ceil(hours * 10) / 10, 1)} h/day
      </Source>
    ),
    rate !== null && rate >= 1 && (
      <Source tip={`The machine's speed is the vendor's claim, not tested. At about ${digits(rate, 1)} dumplings an hour, folding takes the operator so long that the machine costs the same as ${to}. ` +
        `Any slower and ${to} is the best plan.\n${from('machine_rate_per_hr')}`}>
        machine &lt; {whole(Math.floor(rate))}/hr
      </Source>
    ),
    !apart && below,
  ].filter(Boolean)
  return (
    <p className="muted flips">
      Flips to {to} if: {ifs.map((x, i) => <Fragment key={i}>{i > 0 && '\u00a0· '}{x}</Fragment>)}.
      {apart && <> To {INSTEAD[under.to]} {below}.</>}
    </p>
  )
}
