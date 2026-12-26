// What one dumpling costs each way: a bar a way, cut into what you pay for, and why the best one is the cheapest. Pieces the price shocks moved are striped.
import type { ReactNode } from 'react'
import { money, money3, pctShort } from './format'
import { PIECES, whyBest, worth } from './pieces'
import { Section } from './Section'
import { Source } from './Source'
import type { Method, OptimizeResult } from './types'
import { WAYS, workedOut, type weights } from './words'

/** [the settings whose source is shown, the rest it's worked out from] */
type From = [string[], string[]]
const RECIPE = ['pork_g', 'wrapper_g', 'cabbage_g', 'other_filling_g']
const LB = ['cabbage_usd_per_lb', 'other_filling_usd_per_lb']
const HAND: From = [['min_shift_hours', 'prep_hours_per_day', 'wage_hr'], ['max_shift_hours', 'fold_rate_per_hr', 'folders', 'qty_per_day']]
const MACHINE: From = [['machine_setup_clean_hours_per_day', 'prep_hours_per_day', 'wage_hr'], ['machine_rate_per_hr', 'operator_min_shift_hours', 'qty_per_day']]
const both = (i: 0 | 1) => [...new Set([...HAND[i], ...MACHINE[i]])]
const LABOR: Record<Method, From> = { buy: [[], []], hand: HAND, machine: MACHINE, mixed: [['hand_share', ...both(0)], both(1)] }

const FROM: Record<(typeof PIECES)[number]['key'], (m: Method) => From> = {
  ingredients: (m) => [RECIPE, [...LB, m === 'buy' ? 'passthrough_pct' : 'waste_pct']],
  labor: (m) => LABOR[m],
  machine: () => [['machine_price'], ['machine_life_years', 'open_days_per_year', 'machine_maintenance_pct_per_year', 'qty_per_day']],
  rent: () => [['rent_energy_per_day'], ['qty_per_day']],
  supplier: () => [['buy_case_price', 'buy_dumpling_g'], ['buy_case_count', 'buy_case_price_date', 'wrapper_dough_g', 'passthrough_lag_months', ...RECIPE, ...LB, 'passthrough_pct']],
  delivery: (m) => [['delivery_miles'], ['truck_mpg', m === 'buy' ? 'buy_deliveries_per_week' : 'make_deliveries_per_week', 'open_days_per_week', 'qty_per_day']],
}
const STORES = ['ingredients', 'supplier', 'delivery'] // these follow the latest store prices too

/** what the amount alone doesn't say */
const note = (key: string, m: Method) =>
  key === 'supplier' ? " Their labor, freezer and margin: what's left of the case price after the food inside, for enough frozen dumplings to match one of yours by weight."
    : key === 'ingredients' && m === 'buy' ? ' The food inside, by your own recipe.'
      : key === 'labor' && m !== 'machine' ? ' A folder is paid for a whole shift, however little there is to prep and fold.' : ''

/** children go under the bars. without a plan there's nothing to draw yet, or the summary says what's wrong */
export function Costs({ plan, grams, source, children }: {
  plan: OptimizeResult | null; grams: ReturnType<typeof weights>; /** where a setting's value comes from */ source: (key: string) => string; children?: ReactNode
}) {
  return (
    <Section id="costs" title="Cost per dumpling">
      {plan ? <Ways plan={plan} grams={grams} source={source} /> : <p className="muted">This shows once there's a best plan.</p>}
      {children}
    </Section>
  )
}

function Ways({ plan, grams, source }: { plan: OptimizeResult; grams: ReturnType<typeof weights>; source: (key: string) => string }) {
  const rows = WAYS.flatMap(([m, name]) => {
    const [now, today] = [plan.breakdown[m], plan.breakdown_today[m]] as (Record<string, number> | null | undefined)[]
    if (!now || !today) return [] // no price for it
    const total = worth(now, Object.keys(now))
    const pieces = PIECES.filter((p) => p.parts.some((k) => k in now)).map((p) => {
      const [value, before] = [worth(now, p.parts), worth(today, p.parts)]
      const moved = Math.abs(value - before) > 1e-9 // the same sum added up in another order is a hair off, not moved
      const by = value / before - 1 // said too, as a small move can look the same to a tenth of a cent
      const was = moved ? ` It was ${money3(before)} before the price shocks (${by > 0 ? '+' : ''}${pctShort(by)}).` : ''
      const parts = p.parts.filter((k) => k in now)
      const split = parts.length > 1 ? `: ${parts.map((k) => `${k === 'folding' && m !== 'hand' ? 'folding, machine setup and cleaning' : k} ${money3(now[k])}`).join(', ')}` : ''
      const [shown, rest] = FROM[p.key](m)
      const tip = `${money3(value)} a dumpling, ${pctShort(value / total)} of the ${name.toLowerCase()} cost${split}.${note(p.key, m)}${was}\n` +
        `${workedOut([...shown, ...rest], STORES.includes(p.key))}\n${shown.map(source).join('\n')}`
      return { ...p, value, tip, moved, look: `piece ${p.key}${moved ? ' moved' : ''}` }
    })
    return [{ m, name, total, pieces }]
  })
  const longest = Math.max(...rows.map((r) => r.total))
  const frozen = rows.find((r) => r.m === 'buy')
  const each = grams ? grams.ours / grams.theirs : 1 // frozen dumplings to one of yours; the delivery isn't by weight
  const trip = plan.breakdown.buy?.delivery ?? 0
  return (
    <>
      {rows.map(({ m, name, total, pieces }) => (
        <div key={m} role="group" aria-label={name} className={`cost ${m === 'buy' ? 'buy' : 'make'}${m === plan.best ? ' best' : ''}`}>
          <span className="name">{m === plan.best ? `✓ ${name}` : name}</span>
          <span className="total">{money(total)}</span>
          <div className="bar" aria-hidden="true">
            {/* the supplier's piece is what's left of the case price, so it can be under zero: then it isn't drawn */}
            {pieces.filter((x) => x.value > 0).map((x) => <div key={x.key} className={x.look} style={{ width: `${(x.value / longest) * 100}%` }}><span>{money3(x.value)}</span></div>)}
          </div>
          <div className="taps">
            {pieces.map((x) => (
              <Source key={x.key} tip={x.tip} label={x.moved ? `${x.name} ${money3(x.value)}, moved` : undefined}>
                <i className={`swatch ${x.look}`} />
                {x.name} {money3(x.value)}
              </Source>
            ))}
          </div>
        </div>
      ))}
      <p>{whyBest(plan)}</p>
      {frozen && each.toFixed(1) !== '1.0' && (
        <p className="muted">
          Frozen is the price of{' '}
          <Source tip={`Yours weighs ${Math.round(grams!.ours * 10) / 10} g, a frozen one ${grams!.theirs} g. A smaller dumpling is less food, so the cost is for the same weight.\n${source('buy_dumpling_g')}`}>{each.toFixed(1)} frozen dumplings</Source>
          , as heavy as one of yours. One alone is {money((frozen.total - trip) / each + trip)}.
        </p>
      )}
      {rows.some((r) => r.pieces.some((x) => x.moved)) && <p className="muted">Striped: moved by the price shocks.</p>}
      <p className="muted">
        <Source tip={`Machine numbers assume the vendor's claim, not tested. It makes 35 g dumplings too, but the vendor doesn't say how fast.\n${source('machine_rate_per_hr')}`}>
          Vendor claim: 4,800/hr
        </Source>
      </p>
    </>
  )
}
