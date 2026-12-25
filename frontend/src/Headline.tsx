// Top of the page: what it's for, the best plan, and what it earns.
import { Fragment, useState, type ReactNode } from 'react'
import { change, dollars, money, moneyUp, pct, pct1, pctShort, whole } from './format'
import type { Assumptions, Competitors, Config, Method, OptimizeResult } from './types'
import { CostParts } from './CostParts'
import { Source } from './Source'
import { Bars, Loading, Problem } from './ui'
import type { Load } from './useLoad'
import type { Typed } from './plan'
import { BUY_FROM, FINISHED, FOLD_FROM, INSTEAD, LABELS, MAKE_FROM, origin, PLAN, WAYS, workedOut } from './words'

const BEFORE = 'Before serving, the dining room and your other bills.'

function Tile({ label, tip, tone = '', small, children }: {
  label: string; tip: string; tone?: string; small?: string; children: ReactNode
}) {
  return (
    <div className={`card tile ${tone}`}>
      <p className="big">
        <Source tip={tip}>{children}</Source>
      </p>
      <span className="label">{label}</span>
      {small && <p>{small}</p>}
    </div>
  )
}

const digits = (n: number, most: number) => n.toLocaleString('en-US', { maximumFractionDigits: most })

/** where the best plan changes. every number is rounded to the side where what it says is true: hours up, the rest down.
 *  more hours than a day has take a second person, so they aren't offered */
function Flips({ p, wage, from }: { p: OptimizeResult; wage: number; from: (key: string) => string }) {
  const { operator_hours: hours, machine_rate_per_hr: rate, under_qty: under } = p.flips
  if (hours === null && !under) return null
  const to = INSTEAD[hours === null ? under!.to : p.runner_up]
  const { folding, prep } = p.breakdown.machine
  const below = under && (
    <Source tip={`At about ${digits(under.qty, 1)} dumplings a day, ${INSTEAD[under.to]} and ${INSTEAD[p.best]} cost the same. Just under that, ${INSTEAD[under.to]} is the best plan. ` +
      `With fewer dumplings, each one carries more of the costs that are the same every day, like rent and setup.\n${from('qty_per_day')}`}>
      under {whole(Math.floor(under.qty))}/day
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

/** [what you type, its label, the shop's number it stands in for, step] */
const CONTROLS = [
  ['qty', 'dumplings / day', 'qty_per_day', 1],
  ['price', 'menu price, $', 'menu_price_per_dumpling', 0.01],
  ['margin', 'profit margin, %', 'target_margin', 1],
] as const

/** children (the button that applies the plan) go under the costs */
export function Headline({ plan, typed, onType, assumptions, config, competitors, children }: {
  plan: Load<OptimizeResult>; typed: Typed; onType: (t: Typed) => void; assumptions: Assumptions; config: Config; competitors: Competitors
  children?: ReactNode
}) {
  const [open, setOpen] = useState(true)
  const [inside, setInside] = useState(false) // here, so it's as you left it when the summary opens again
  const value = (k: string) => (config[k] ?? assumptions[k]?.value ?? null) as number | null
  const from = (k: string) => {
    const box = CONTROLS.find(([, , key]) => key === k)
    return origin(k, assumptions, config, box !== undefined && !!typed[box[0]])
  }
  const parts = FINISHED.map(value)
  const ours = parts.every((g) => g !== null) ? (parts as number[]).reduce((a, b) => a + b, 0) : null
  const theirs = value('buy_dumpling_g')
  const costTips: Record<Method, string> = {
    machine: workedOut([...MAKE_FROM, ...FOLD_FROM.machine]),
    hand: `${workedOut([...MAKE_FROM, ...FOLD_FROM.hand])} A folder is paid for a whole shift, however few there are to fold.\n${from('min_shift_hours')}`,
    buy: workedOut(BUY_FROM) + (ours === null || theirs === null ? '' :
      ` A frozen dumpling weighs ${theirs} g and yours weighs ${Math.round(ours * 10) / 10} g (${FINISHED.map((k) => `${LABELS[k]} ${value(k)} g`).join(', ')}),` +
      ` so this is for enough frozen dumplings to match one of yours by weight.\n${from('buy_dumpling_g')}`),
  }
  const p = plan.data
  const cost = p?.costs[p.best] ?? null
  // compared to one decimal, so 69.7% is short of 70% and says so
  const short = p !== null && Math.round(p.margin * 1000) < Math.round(p.target_margin * 1000)
  const margin = p && (short && pct(p.margin) === pct(p.target_margin) ? pct1(p.margin) : pct(p.margin))
  const median = competitors.median_per_piece
  const jiaozi = competitors.competitors.filter((c) => c.dumpling === 'jiaozi')
  return (
    <section className="stack">
      <h1>Optimizing a dumpling shop</h1>
      <p className="muted">Make or buy, and at what price.</p>
      {plan.error && <Problem what="work out the best plan" error={plan.error} />}
      {!p && plan.loading && <Loading what="the best plan" />}
      {p && cost !== null && (
        <p className="big" aria-live="polite">
          {`Best plan: ${PLAN[p.best]}. ${money(cost)} a dumpling, ${margin} margin.`}
        </p>
      )}
      {p && <Flips p={p} wage={value('wage_hr') ?? 0} from={from} />}
      <button className="group" aria-expanded={open} aria-controls={open ? 'summary' : undefined} onClick={() => setOpen(!open)}>
        {open ? 'Hide summary' : 'Show summary'}
      </button>
      {open && (
        <div id="summary" className="card stack">
          {p && cost !== null && (
            <div className="tiles">
              <Tile label="cost / dumpling" tone={p.best === 'buy' ? 'buy' : 'make'} tip={costTips[p.best]}>
                {money(cost)}
              </Tile>
              <Tile label="menu price" tip={from('menu_price_per_dumpling')}>
                {money(p.menu_price)}
              </Tile>
              <Tile
                label="margin"
                tone={short ? 'warn' : ''}
                tip={`(${money(p.menu_price)} − ${money(cost)}) / ${money(p.menu_price)}. ${BEFORE}\n${from('target_margin')}`}
                small={`${moneyUp(p.price_for_target)} for ${pctShort(p.target_margin)}`}
              >
                {margin}
              </Tile>
              <Tile
                label="profit / day"
                tip={`${money(p.keep_per_dumpling)} a dumpling, ${whole(p.qty_per_day)} a day, ${dollars(p.profit_per_year)} a year. ${BEFORE}\n` +
                  `${from('qty_per_day')}\n${from('open_days_per_year')}`}
              >
                {dollars(p.profit_per_day)}
              </Tile>
              {median !== null && (
                <Tile
                  label="vs CA median"
                  tip={`The middle price for one jiaozi is ${money(median)}.\n` +
                    jiaozi.map((c) => `${c.name}: ${money(c.per_piece)}, read ${c.read}. ${c.url}`).join('\n')}
                >
                  {change(median, p.menu_price)}
                </Tile>
              )}
            </div>
          )}
          <div className="controls">
            {CONTROLS.map(([k, label, key, step]) => {
              const shops = value(key) === null ? '' : String(k === 'margin' ? Math.round(value(key)! * 1000) / 10 : value(key))
              return (
                <label key={k} className="field">
                  <span className="label">{label}</span>
                  <input
                    type="number"
                    min={0}
                    step={step}
                    value={typed[k] ?? shops}
                    placeholder={shops}
                    onChange={(e) => onType({ ...typed, [k]: e.target.value })}
                  />
                </label>
              )
            })}
          </div>
          {p && (
            <Bars
              rows={WAYS.flatMap(([m, name]) => {
                const each = p.costs[m]
                // the tick says which one is best without its color
                return each === null ? [] : [{ name: m === p.best ? `✓ ${name}` : name, value: each, tip: costTips[m], tone: m === 'buy' ? 'buy' as const : 'make' as const, best: m === p.best }]
              })}
            />
          )}
          {p && <CostParts plan={p} source={from} open={inside} onOpen={setInside} />}
          {children}
          <p className="muted">
            {p && Object.values(p.shocks).some((x) => x !== 0) && 'With the price shocks set below. '}
            <Source tip={`Machine numbers assume the vendor's claim, not tested, on a machine made for dumplings smaller than ours.\n${from('machine_rate_per_hr')}`}>
              Vendor claim: 4,800/hr
            </Source>
          </p>
        </div>
      )}
    </section>
  )
}
