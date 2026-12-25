// What's in each cost: one bar a way, split into its parts. Parts the price shocks moved are hatched.
import { money3, pctShort } from './format'
import type { Method, OptimizeResult } from './types'
import { Source } from './Source'
import { WAYS, workedOut } from './words'

/** the settings it's worked out from, the one whose source is shown first; stores = the latest store prices too */
type Part = [key: string, name: string, from: string[], stores?: 'stores']

const delivery = (trips: string): Part => ['delivery', 'Delivery gas', ['delivery_miles', 'truck_mpg', trips, 'open_days_per_week', 'qty_per_day'], 'stores']
const make = (folding: string[], machine: Part[]): Part[] => [
  ['pork', 'Pork', ['pork_g', 'waste_pct'], 'stores'],
  ['flour', 'Flour', ['wrapper_g', 'waste_pct'], 'stores'],
  ['cabbage', 'Cabbage', ['cabbage_g', 'cabbage_usd_per_lb', 'waste_pct']],
  ['seasoning', 'Seasoning', ['other_filling_g', 'other_filling_usd_per_lb', 'waste_pct']],
  ['folding', 'Folding labor', [...folding, 'qty_per_day']],
  ['prep', 'Prep labor', ['prep_hours_per_day', 'wage_hr', 'qty_per_day']],
  ['rent_energy', 'Rent, energy, water', ['rent_energy_per_day', 'qty_per_day']],
  ...machine,
  delivery('make_deliveries_per_week'),
]
const FOOD = ['pork_g', 'cabbage_g', 'wrapper_g', 'other_filling_g', 'cabbage_usd_per_lb', 'other_filling_usd_per_lb', 'passthrough_pct']
const HAND = ['min_shift_hours', 'max_shift_hours', 'prep_hours_per_day', 'wage_hr', 'fold_rate_per_hr', 'folders']
const OPERATOR = ['machine_setup_clean_hours_per_day', 'machine_rate_per_hr', 'wage_hr', 'operator_min_shift_hours']
const MACHINE: Part[] = [['machine', 'Machine', ['machine_price', 'machine_life_years', 'open_days_per_year', 'machine_maintenance_pct_per_year', 'qty_per_day']]]
const PARTS: Record<Method, Part[]> = {
  buy: [
    ['food', 'Food inside', FOOD, 'stores'],
    ['supplier', "Supplier's labor, freezer, margin", ['buy_case_price', 'buy_case_count', 'buy_case_price_date', 'buy_dumpling_g', 'wrapper_dough_g', 'passthrough_lag_months', ...FOOD], 'stores'],
    delivery('buy_deliveries_per_week'),
  ],
  hand: make(HAND, []),
  machine: make(OPERATOR, MACHINE),
  mixed: make(['hand_share', ...new Set([...HAND, ...OPERATOR])], MACHINE),
}

/** by hand both come out of one paid shift, which the amounts alone don't say */
const BY_HAND: Record<string, string> = {
  folding: " Includes the rest of the paid shift when there's less to fold.",
  prep: " It's inside the folder's paid shift until that is full; before then, less prep saves nothing.",
}

const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0)

/** source = where a setting's value comes from */
export function CostParts({ plan, source, open, onOpen }: {
  plan: OptimizeResult; source: (key: string) => string; open: boolean; onOpen: (open: boolean) => void
}) {
  const rows = WAYS.flatMap(([m, name]) => {
    const [now, today] = [plan.breakdown[m], plan.breakdown_today[m]] as (Record<string, number> | null)[]
    if (!now || !today) return []
    const total = sum(Object.values(now))
    const parts = PARTS[m].map(([key, label, from, stores]) => {
      // the same sum added up in another order is a hair off, not moved
      const moved = Math.abs(now[key] - today[key]) > 1e-9
      const by = now[key] / today[key] - 1 // said too, as a small move can look the same to a tenth of a cent
      const was = moved ? ` It was ${money3(today[key])} before the price shocks (${by > 0 ? '+' : ''}${pctShort(by)}).` : ''
      const tip = `${money3(now[key])} a dumpling, ${pctShort(now[key] / total)} of the ${name.toLowerCase()} cost.${((m === 'hand' || m === 'mixed') && BY_HAND[key]) || ''}${was}\n${workedOut(from, !!stores)}\n${source(from[0])}`
      return { key, label, moved, tip, value: now[key], today: today[key], look: `part ${key}${moved ? ' moved' : ''}` }
    })
    return [{ m, name, total, parts }]
  })
  const longest = Math.max(...rows.map((r) => r.total))
  const machine = rows.find((r) => r.m === 'machine')!
  const before = sum(machine.parts.map((x) => x.today))
  return (
    <>
      <button className="group" aria-expanded={open} aria-controls={open ? 'cost-parts' : undefined} onClick={() => onOpen(!open)}>
        What's in the cost
      </button>
      {open && (
        <div id="cost-parts" className="stack">
          {rows.map(({ m, name, parts }) => (
            <div key={m} role="group" aria-label={name} className={`split ${m === 'buy' ? 'buy' : 'make'}${m === plan.best ? ' best' : ''}`}>
              <span className="name">{m === plan.best ? `✓ ${name}` : name}</span>
              <div className="bar" aria-hidden="true">
                {/* the supplier's part is what's left of the case price, so it can be under zero: then it isn't drawn */}
                {parts.map((x) => <div key={x.key} className={x.look} style={{ width: `${(Math.max(0, x.value) / longest) * 100}%` }} />)}
              </div>
              <div className="taps">
                {parts.map((x) => (
                  <Source key={x.key} tip={x.tip} label={x.moved ? `${x.label}, moved` : undefined}>
                    <i className={`swatch ${x.look}`} />
                    {x.label}
                  </Source>
                ))}
              </div>
            </div>
          ))}
          {Object.values(plan.shocks).some((x) => x !== 0) && (
            <p className="muted">
              {`${pctShort(sum(machine.parts.filter((x) => x.moved).map((x) => x.today)) / before)} of the machine cost moved, so the total moved ${pctShort(machine.total / before - 1)}.`}
            </p>
          )}
        </div>
      )}
    </>
  )
}
