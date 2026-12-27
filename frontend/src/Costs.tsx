// What one dumpling costs each way: a bar a way, cut into what you pay for, and why the best one is the cheapest. Pieces a price change moved are striped.
import type { ReactNode } from 'react'
import { money, pct } from './format'
import { cents, PIECES, whyBest, worth } from './pieces'
import { Section } from './Section'
import { Source } from './Source'
import { PREP } from './steps'
import type { Method, OptimizeResult } from './types'
import { NAMES, WAYS, type weights } from './words'

/** [the settings whose source is shown, the rest that count] */
type From = [string[], string[]]
const RECIPE = ['pork_g', 'wrapper_g', 'cabbage_g', 'other_filling_g']
const LB = ['cabbage_usd_per_lb', 'other_filling_usd_per_lb']
const MIXING = PREP.slice(1)
const HAND: From = [['min_shift_hours', 'prep_cleanup_minutes_per_day', 'wage_hr'], [...MIXING, 'max_shift_hours', 'fold_rate_per_hr', 'folders', 'qty_per_day']]
const MACHINE: From = [['machine_setup_clean_hours_per_day', 'prep_cleanup_minutes_per_day', 'wage_hr'], [...MIXING, 'machine_rate_per_hr', 'operator_min_shift_hours', 'qty_per_day']]
const both = (i: 0 | 1) => [...new Set([...HAND[i], ...MACHINE[i]])]
const LABOR: Record<Method, From> = { buy: [[], []], hand: HAND, machine: MACHINE, mixed: [['hand_share', ...both(0)], both(1)] }

/** what a bad dumpling costs is in every piece of a good one's cost */
const BAD: Record<Method, string[]> = { buy: [], hand: ['hand_scrap_pct'], machine: ['machine_scrap_pct'], mixed: ['hand_scrap_pct', 'machine_scrap_pct'] }

/** extra = there's more than one steamer */
const FROM: Record<(typeof PIECES)[number]['key'], (m: Method, extra: boolean) => From> = {
  ingredients: (m) => [RECIPE, [...LB, m === 'buy' ? 'passthrough_pct' : 'waste_pct']],
  labor: (m) => LABOR[m],
  machine: () => [['machine_price'], ['machine_life_years', 'open_days_per_year', 'machine_maintenance_pct_per_year', 'qty_per_day']],
  rent: (m, extra) => [[...(m === 'buy' ? [] : ['rent_energy_per_day']), ...(extra ? ['steamer_energy_per_day'] : [])], [...(extra ? ['steamers'] : []), 'qty_per_day']],
  supplier: () => [['buy_case_price', 'buy_dumpling_g'], ['buy_case_count', 'buy_case_price_date', 'dough_water_share', 'passthrough_lag_months', ...RECIPE, ...LB, 'passthrough_pct']],
  delivery: (m) => [['delivery_miles'], ['truck_mpg', m === 'buy' ? 'buy_deliveries_per_week' : 'make_deliveries_per_week', 'open_days_per_week', 'qty_per_day']],
}
const STORES = ['ingredients', 'supplier', 'delivery'] // these follow the latest store prices too

/** what the amount alone doesn't say */
const note = (key: string, m: Method) =>
  key === 'supplier' ? " Their labor, freezer and profit: the case price minus the food inside, at equal weight."
    : key === 'rent' && m === 'buy' ? " Only the extra steamers' power: frozen dumplings get steamed too."
    : key === 'ingredients' && m === 'buy' ? ' The food inside, by your recipe.'
      : key === 'labor' && m !== 'machine' ? ` A folder is paid a whole shift, busy or not.${m === 'mixed' ? " The machine's operator is paid too." : ''}` : ''

/** children go under the bars. without a plan there's nothing to draw yet, or the summary says what's wrong */
export function Costs({ plan, grams, source, children }: {
  plan: OptimizeResult | null; grams: ReturnType<typeof weights>; /** where a setting's value comes from */ source: (key: string) => string; children?: ReactNode
}) {
  return (
    <Section id="costs" title="Cost per dumpling">
      {plan ? <Ways plan={plan} grams={grams} source={source} /> : <p className="muted">This shows once there's a cheapest plan.</p>}
      {children}
    </Section>
  )
}

function Ways({ plan, grams, source }: { plan: OptimizeResult; grams: ReturnType<typeof weights>; source: (key: string) => string }) {
  const { delivery = 0, rent_energy: steaming = 0 } = plan.breakdown.buy ?? {} // steaming = running the steamers after the first
  const rows = WAYS.flatMap(([m, name]) => {
    const [now, today] = [plan.breakdown[m], plan.breakdown_today[m]] as (Record<string, number> | null | undefined)[]
    if (!now || !today) return [] // no price for it
    const total = worth(now, Object.keys(now))
    const pieces = PIECES.filter((p) => p.parts.some((k) => k in now)).map((p) => {
      const [value, before] = [worth(now, p.parts), worth(today, p.parts)]
      const moved = Math.abs(value - before) > 1e-9 // the same sum added up in another order is a hair off, not moved
      const was = !moved ? '' : cents(value) === cents(before) ? ' The price change moved it under a cent.' : ` It was ${cents(before)} before the price change.`
      const parts = p.parts.filter((k) => k in now)
      const split = parts.length > 1 ? `: ${parts.map((k) => `${k === 'folding' && m !== 'hand' ? 'folding, setup and cleaning' : k} ${cents(now[k])}`).join(', ')}` : ''
      const share = value > 0 && value / total < 0.005 ? 'Under 1%' : pct(value / total)
      const [shown, rest] = FROM[p.key](m, steaming > 0)
      const also = [...[...rest, ...BAD[m]].map((k) => NAMES[k] ?? k), ...(STORES.includes(p.key) ? ['the latest store prices'] : [])]
      const tip = `${share} of the cost${split}.${note(p.key, m)}${was}\n${shown.map(source).join('\n')}\nAlso counted: ${also.join(', ')}.`
      return { ...p, value, tip, moved, look: `piece ${p.key}${moved ? ' moved' : ''}` }
    })
    return [{ m, name, total, pieces }]
  })
  const longest = Math.max(...rows.map((r) => r.total))
  const frozen = rows.find((r) => r.m === 'buy')
  const each = grams ? grams.ours / grams.theirs : 1 // frozen dumplings to one of yours; the delivery and the steaming aren't by weight
  const [yours, theirs] = [grams?.ours, grams?.theirs].map((g) => g?.toFixed(1))
  const flat = delivery + steaming
  return (
    <>
      {rows.map(({ m, name, total, pieces }) => (
        <div key={m} role="group" aria-label={name} className={`cost ${m === 'buy' ? 'buy' : 'make'}${m === plan.best ? ' best' : ''}`}>
          <span className="name">{m === plan.best ? `✓ ${name}` : name}</span>
          <span className="total">{money(total)}</span>
          <div className="bar" aria-hidden="true">
            {/* the supplier's piece is what's left of the case price, so it can be under zero: then it isn't drawn */}
            {pieces.filter((x) => x.value > 0).map((x) => <div key={x.key} className={x.look} style={{ width: `${(x.value / longest) * 100}%` }}><span>{cents(x.value)}</span></div>)}
          </div>
          <div className="taps">
            {pieces.map((x) => (
              <Source key={x.key} tip={x.tip} label={x.moved ? `${x.name} ${cents(x.value)}, moved` : undefined}>
                <i className={`swatch ${x.look}`} />
                {x.name} {cents(x.value)}
              </Source>
            ))}
          </div>
        </div>
      ))}
      <p>{whyBest(plan)}</p>
      {frozen && yours !== theirs && (
        <p className="muted">
          We compare equal weight:{' '}
          <Source tip={`A smaller dumpling is less food. One frozen dumpling alone costs ${money((frozen.total - flat) / each + flat)}.\n${source('buy_dumpling_g')}`}>yours is {yours} g, a frozen one {theirs} g</Source>.
        </p>
      )}
      {rows.some((r) => r.pieces.some((x) => x.moved)) && <p className="muted">Striped: moved by the price change.</p>}
    </>
  )
}
