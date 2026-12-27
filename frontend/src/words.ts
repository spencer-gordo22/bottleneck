// Plain-English words for the screen: setting names, units, roles, actions and the headline.
import { cash, commas, decimals, money, share, usd, whole } from './format'
import type { ActionName, Assumption, Assumptions, ChangedObject, Choice, Config, Decision, LinkName, Method, ObjectProperty, ObjectType, OptimizeResult, Role, Station, Summary, SweepResult } from './types'
import { signed } from './shocks'

/** every key in data/assumptions.json, spelled out for the ontology */
export const LABELS: Record<string, string> = {
  pork_g: 'pork in each dumpling',
  cabbage_g: 'cabbage in each dumpling',
  wrapper_g: 'flour in each wrapper',
  dough_water_share: 'water in the dough, as a share of its flour',
  other_filling_g: 'seasoning: soy, sesame oil, wine, hoisin, ginger, scallion',
  fold_rate_per_hr: 'dumplings one person folds an hour',
  folder_day_swing: "how much a good or bad day changes a folder's speed",
  wage_hr: "hourly pay for a folder or the machine's operator",
  min_shift_hours: 'shortest shift a folder is paid for',
  max_shift_hours: 'longest a folder works in a day',
  prep_cleanup_minutes_per_day: 'time to clean up after making dough and filling',
  dough_mix_minutes: 'time to mix the dough',
  filling_mix_minutes: 'time to mix the filling',
  mix_batch_dumplings: 'dumplings from one mix of dough and filling',
  folders: 'fewest people folding by hand at once',
  hand_share: 'share folded by hand when the machine folds the rest',
  machine_price: 'price of a folding machine',
  machine_listing_price: 'price of a folding machine in China',
  machine_duty_pct: 'import duty on the machine, as a share of its price in China',
  machine_freight: 'shipping the machine by sea',
  machine_rate_per_hr: 'dumplings the machine folds an hour',
  machine_slowest_rate_per_hr: 'dumplings an hour from the slowest machine we found',
  machine_life_years: 'years the machine lasts',
  machine_setup_clean_hours_per_day: 'time to set up and clean the machine',
  operator_min_shift_hours: 'shortest shift the machine operator is paid for',
  machine_maintenance_pct_per_year: "machine upkeep a year, as a share of its price",
  waste_pct: 'share of ingredients thrown out',
  hand_scrap_pct: 'share of dumplings folded by hand that come out bad',
  machine_scrap_pct: 'share of dumplings folded by machine that come out bad',
  rent_energy_per_day: 'extra daily cost of making your own (kitchen space, gas, water)',
  shop_lease_per_month: 'full shop lease (paid either way)',
  buy_case_price: 'price of a case of frozen dumplings',
  buy_case_count: 'dumplings in a case',
  buy_dumpling_g: 'weight of one frozen dumpling',
  buy_case_price_date: 'month that case price is from',
  delivery_miles: 'miles per delivery trip',
  truck_mpg: "your van's miles per gallon",
  buy_deliveries_per_week: 'frozen dumpling deliveries',
  make_deliveries_per_week: 'ingredient runs',
  open_days_per_week: 'days open a week',
  open_days_per_year: 'days open a year',
  passthrough_pct: 'how much the supplier passes on',
  passthrough_lag_months: 'how long before the supplier passes it on',
  cabbage_usd_per_lb: 'cabbage price',
  other_filling_usd_per_lb: 'price of the other filling',
  min_pork_share: "least pork you'll allow in the filling",
  learning_rate: 'fold time saved each time a folder has folded twice as many',
  inventory_pork_lbs: 'pork on hand',
  inventory_flour_lbs: 'flour on hand',
  inventory_cabbage_lbs: 'cabbage on hand',
  qty_per_day: 'dumplings a day',
  menu_price_per_dumpling: 'menu price per dumpling',
  first_batch: 'dumplings folded before the fold speed was timed',
  orders_per_hour: 'orders each hour',
  dumplings_per_order: 'dumplings in an order',
  steamer_capacity: 'dumplings the steamer holds',
  steam_minutes: 'minutes to steam a batch',
  steam_max_wait_minutes: 'longest wait before a part-full steamer goes in',
  steamers: 'steamers cooking at once',
  steamer_price: 'price of one more steamer',
  steamer_energy_per_day: 'daily energy for one more steamer',
  serve_minutes_per_order: 'minutes to plate and hand over an order',
  fold_cv_new: "how much a new folder's speed varies",
  fold_cv_hand: "how much an experienced folder's speed varies",
  fold_cv_machine: 'how much machine folding speed varies',
  serve_cv: 'how much serving time varies',
  setup_lease_deposit: 'lease deposit',
  setup_buildout: 'building out the shop',
  setup_equipment: 'kitchen equipment, without a folding machine',
  setup_permits: 'permits and licenses',
  setup_opening_inventory: 'first food and supplies',
  setup_lease_deposit_lean: 'lease deposit, lean',
  setup_buildout_lean: 'building out the shop, lean',
  setup_equipment_lean: 'kitchen equipment, lean',
  setup_permits_lean: 'permits and licenses, lean',
  setup_opening_inventory_lean: 'first food and supplies, lean',
  labor_mode: 'folding by hand or by machine',
}

/** the same in a few words, for everywhere else. lower case, as in a sentence; capital() starts a line with one */
export const NAMES: Record<string, string> = {
  pork_g: 'pork each',
  cabbage_g: 'cabbage each',
  wrapper_g: 'flour each',
  dough_water_share: 'water in the dough',
  other_filling_g: 'seasoning each',
  fold_rate_per_hr: 'folding speed',
  folder_day_swing: 'good or bad day',
  wage_hr: 'hourly pay',
  min_shift_hours: 'shortest shift',
  max_shift_hours: 'longest shift',
  prep_cleanup_minutes_per_day: 'prep cleanup',
  dough_mix_minutes: 'mixing dough',
  filling_mix_minutes: 'mixing filling',
  mix_batch_dumplings: 'mix size',
  folders: 'people folding',
  hand_share: 'share by hand',
  machine_price: 'machine price',
  machine_listing_price: 'machine price abroad',
  machine_duty_pct: 'machine duty',
  machine_freight: 'machine shipping',
  machine_rate_per_hr: 'machine speed',
  machine_slowest_rate_per_hr: 'slowest machine listed',
  machine_life_years: 'machine life',
  machine_setup_clean_hours_per_day: 'machine setup and cleaning',
  operator_min_shift_hours: "operator's shortest shift",
  machine_maintenance_pct_per_year: 'yearly machine upkeep',
  waste_pct: 'food wasted',
  hand_scrap_pct: 'bad dumplings by hand',
  machine_scrap_pct: 'bad dumplings by machine',
  rent_energy_per_day: 'kitchen costs',
  shop_lease_per_month: 'shop rent',
  buy_case_price: 'frozen case price',
  buy_case_count: 'frozen case size',
  buy_dumpling_g: 'frozen dumpling weight',
  buy_case_price_date: 'case price month',
  delivery_miles: 'delivery distance',
  truck_mpg: 'van mileage',
  buy_deliveries_per_week: 'frozen deliveries',
  make_deliveries_per_week: 'ingredient runs',
  open_days_per_week: 'days open a week',
  open_days_per_year: 'days open a year',
  passthrough_pct: 'share passed on',
  passthrough_lag_months: 'supplier delay',
  cabbage_usd_per_lb: 'cabbage price',
  other_filling_usd_per_lb: 'seasoning price',
  min_pork_share: 'least pork allowed',
  learning_rate: 'gain from practice',
  inventory_pork_lbs: 'pork on hand',
  inventory_flour_lbs: 'flour on hand',
  inventory_cabbage_lbs: 'cabbage on hand',
  qty_per_day: 'dumplings a day',
  menu_price_per_dumpling: 'menu price',
  first_batch: 'practice so far',
  orders_per_hour: 'orders each hour',
  dumplings_per_order: 'order size',
  steamer_capacity: 'steamer size',
  steam_minutes: 'steaming time',
  steam_max_wait_minutes: 'longest steamer wait',
  steamers: 'steamers',
  steamer_price: 'steamer price',
  steamer_energy_per_day: 'steamer energy',
  serve_minutes_per_order: 'serving time',
  fold_cv_new: 'new folder variation',
  fold_cv_hand: 'experienced folder variation',
  fold_cv_machine: 'machine variation',
  serve_cv: 'serving variation',
  setup_lease_deposit: 'lease deposit',
  setup_buildout: 'building work',
  setup_equipment: 'kitchen equipment',
  setup_permits: 'permits and licenses',
  setup_opening_inventory: 'first supplies',
  setup_lease_deposit_lean: 'lease deposit, lean',
  setup_buildout_lean: 'building work, lean',
  setup_equipment_lean: 'kitchen equipment, lean',
  setup_permits_lean: 'permits and licenses, lean',
  setup_opening_inventory_lean: 'first supplies, lean',
  labor_mode: 'folding method',
  // no settings, but the server can refuse them
  lbs: 'pounds',
  quantities: 'dumplings a day',
}
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** where the latest price of a saved series is from: gas has a city, the others are national */
export const storePrice = (series: string) =>
  `latest saved ${series === 'APUS49A74714' ? 'Los Angeles' : 'national'} store price. Source: https://fred.stlouisfed.org/series/${series}`

/** grams of one of your dumplings, with the water in its dough, as in the cost (finished_g in backend/cost.py) */
export const finished = (value: (key: string) => number) =>
  value('pork_g') + value('cabbage_g') + value('wrapper_g') * (1 + value('dough_water_share')) + value('other_filling_g')

/** grams in one of your dumplings and in a frozen one; null when one of them isn't filled in */
export function weights(config: Config, assumptions: Assumptions): { ours: number; theirs: number } | null {
  const value = (k: string) => Number(config[k] ?? assumptions[k]?.value ?? NaN)
  const [ours, theirs] = [finished(value), value('buy_dumpling_g')]
  return theirs && ours ? { ours, theirs } : null // NaN is none
}

/** swap setting names inside a server message for plain words, the ontology's unless given others; web addresses stay as they are */
export const plain = (message: string, names = LABELS) =>
  message.replace(/https?:\/\/\S+|\b(?:[a-z]+(?:_[a-z0-9]+)+|lbs|quantities)\b/g, (k) => k.startsWith('http') ? k : names[k] ?? (ROLES as Record<string, string>)[k]?.toLowerCase() ?? k.replace(/_/g, ' '))

const UNIT_WORDS: Record<string, string> = {
  'g/dumpling': 'g per dumpling',
  'dumplings/hr': 'dumplings an hour',
  'dumplings/case': 'dumplings a case',
  'miles/delivery': 'miles a trip',
  'miles/gal': 'miles a gallon',
  'deliveries/week': 'a week',
  'days/week': 'days a week',
  'days/year': 'days a year',
  'dumplings/day': 'dumplings a day',
  'orders/hour, list': 'orders an hour',
  'dumplings/order': 'dumplings an order',
  'dumplings/batch': 'dumplings a batch',
  'min/batch': 'minutes a batch',
  'min/order': 'minutes an order',
  'min/day': 'minutes a day',
  min: 'minutes',
  'YYYY-MM': '',
  'hours/shift': 'hours',
  'hours/day': 'hours a day',
  count: '',
  'index (1982=100)': '(100 = the price in 1982)',
}
const SHARES = ['fraction', 'share of all filling'] // 0.35 = 35%
const MONEY_UNITS: Record<string, string> = {
  USD: '', 'USD/hr': ' an hour', 'USD/day': ' a day', 'USD/month': ' a month', 'USD/case': ' a case', 'USD/lb': ' a lb', 'USD/gal': ' a gallon', 'USD/dumpling': ' a dumpling',
}

export const PLAN: Record<Method, string> = { buy: 'buy frozen', hand: 'make by hand', machine: 'make with a machine', mixed: 'mix hand and machine' }
/** the same as something to compare with or switch to */
export const INSTEAD: Record<Method, string> = { buy: 'frozen', hand: 'folding by hand', machine: 'the machine', mixed: 'mixed' }
/** the names beside the bars, in the order they're drawn */
export const WAYS = [['buy', 'Frozen'], ['hand', 'Hand'], ['machine', 'Machine'], ['mixed', 'Mixed']] as const

/** under the cheapest plan: how much of it hangs on what the machine's operator is paid */
export function operatorNote({ by_minute: cheap, on_shift: dear, shift_hours: hours }: OptimizeResult['operator']): string {
  const wins = `${WAYS.find(([way]) => way === cheap)![1]} wins`
  const minimum = `${/^(8|1[18])/.test(String(hours)) ? 'an' : 'a'} ${hours}-hour minimum like the folder`
  if (cheap !== dear) return `${wins} only if the operator is existing staff paid by the minute. On ${minimum}, ${PLAN[dear]}.`
  return cheap === 'machine' || cheap === 'mixed' ? `${wins} even with the operator on ${minimum}.` : `${wins} however the machine's operator is paid.`
}

/** one assumption's value with its unit, exact, for the ontology, e.g. "$16.45 an hour", "70%", "8.5 g per dumpling" */
export function showValue(a: Pick<Assumption, 'value' | 'unit'>): string {
  const { value: v, unit } = a
  if (v === null) return 'not filled in yet'
  if (Array.isArray(v)) return `${v.join(', ')} ${UNIT_WORDS[unit] ?? unit}`
  if (typeof v === 'string') return v
  if (unit in MONEY_UNITS) return money(v) + MONEY_UNITS[unit]
  if (SHARES.includes(unit)) return shown(a) // 12.5%, not 13%
  const words = UNIT_WORDS[unit] ?? unit
  return `${v.toLocaleString('en-US')} ${v === 1 ? words.replace(/^(\w+)s\b/, '$1') : words}`.trim() // 1 hour a day
}

/** the units outside the ontology: the short name in front says the rest, "Pork each: 8.5 g" */
const SHORT_UNITS: Record<string, string> = {
  ...UNIT_WORDS, 'g/dumpling': 'g', 'dumplings/hr': 'dumplings per hour', 'dumplings/case': 'dumplings', 'dumplings/batch': 'dumplings',
  'dumplings/order': 'dumplings', 'dumplings/day': '', 'days/week': '', 'days/year': '',
}
const SHORT_MONEY: Record<string, string> = { ...MONEY_UNITS, 'USD/hr': ' per hour', 'USD/dumpling': ' each' }

/** the same value everywhere else: money to the cent (whole dollars from $100), weights and percents to a tenth, the rest whole, and more
 *  decimals only where that would be untrue. a part of an hour is in minutes. extra = decimals on top, to tell two values apart */
export function shown({ value: v, unit }: Pick<Assumption, 'value' | 'unit'>, extra = 0): string {
  if (v === null) return 'not filled in yet'
  if (Array.isArray(v)) return v.join(', ')
  if (typeof v === 'string') return unit === 'YYYY-MM' ? month(v) : v
  if (unit in SHORT_MONEY) {
    const digits = decimals(v, 2) + extra
    return (digits === 2 ? cash(v) : usd(digits)(v)) + SHORT_MONEY[unit]
  }
  if (SHARES.includes(unit)) return share(Math.max(decimals(v * 100, 0), Number((v * 100).toFixed(1)) % 1 ? 1 : 0) + extra)(v)
  let [n, words] = [v, SHORT_UNITS[unit] ?? unit]
  for (const [long, short] of [['hours', 'minutes'], ['minutes', 'seconds']])
    if (words.startsWith(long) && decimals(n, 0) > 0) [n, words] = [n * 60, words.replace(long, short)]
  const number = n.toLocaleString('en-US', { maximumFractionDigits: decimals(n, unit === 'lb' || unit.startsWith('g/') ? 1 : 0) + extra })
  return `${number} ${number === '1' ? words.replace(/^(\w+)s\b/, '$1') : words}`.trim()
}

/** a value before and after a decision. they never read the same when it did change: 8.51 g → 8.54 g */
function oldNew(old: Assumption['value'], now: Assumption['value'], unit: string): string {
  for (let extra = 0; ; extra++) {
    const [a, b] = [old, now].map((value) => shown({ value, unit }, extra))
    if (a !== b || old === now || extra === 9) return `${a} → ${b}`
  }
}

/** hover text for a number that comes straight from your list */
export function sourceOf(key: string, a: Assumption | undefined): string {
  const name = capital(NAMES[key] ?? key)
  return a ? `${name}: ${shown(a)}. ${whereFrom(a, NAMES)}` : name
}

/** "Source: a shop", "My choice: a guess", "Set by decision #1" */
export function whereFrom({ kind, source: s }: { kind: string; source: string }, names = LABELS): string {
  const source = plain(s, names)
  if (kind === 'decided') return `Set by ${source}`
  return kind === 'sourced' ? `Source: ${source}` : `My choice${source.startsWith('my choice') ? source.slice('my choice'.length) : `: ${source}`}`
}

/** hover text for a number that can also come from a decision, or from a box at the top */
export function origin(key: string, assumptions: Assumptions, config: Config, typed: boolean): string {
  const a = assumptions[key]
  const shops = config[key] === undefined || !a ? sourceOf(key, a)
    : `${capital(NAMES[key] ?? key)}: ${shown({ value: config[key] as Assumption['value'], unit: a.unit })}. Set by a decision.`
  return typed ? shops.replace(': ', ": you changed this. Your shop's own is ") : shops
}

export const ROLES: Record<Role, string> = { owner: 'Owner', kitchen_manager: 'Kitchen manager', prep_cook: 'Prep cook' }

/** copy of the can_do links (backend/ontology.py ACTIONS) and can_approve (approve), only to grey out buttons; the server still checks every request */
export const ALLOWED: Record<ActionName | 'approve', Role[]> = {
  buy_machine: ['owner'],
  switch_mode: ['owner'],
  respond_to_shock: ['owner'],
  change_recipe: ['owner', 'kitchen_manager'],
  change_rule: ['owner'],
  order_supplies: ['owner', 'kitchen_manager'],
  propose_change: ['owner', 'kitchen_manager', 'prep_cook'],
  approve: ['owner'],
}

export const ACTIONS: Record<ActionName | 'reject_proposal', string> = {
  buy_machine: 'Buy machine',
  switch_mode: 'Switch make/buy',
  respond_to_shock: 'Respond to prices',
  change_recipe: 'Change recipe',
  change_rule: 'Change pork rule',
  order_supplies: 'Order supplies',
  propose_change: 'Suggest change',
  reject_proposal: 'Turn down suggestion',
}

/** why a button is greyed out, or null if this role may press it */
export function blockedReason(action: keyof typeof ALLOWED, role: Role | null): string | null {
  if (role === null) return 'Pick your role at the top first.'
  if (ALLOWED[action].includes(role)) return null
  const who = ALLOWED[action].map((r) => ROLES[r].toLowerCase())
  return `Only the ${who.join(' or ')} can do this.`
}

/** what the shop does now */
export type Now = Pick<Summary, 'mode' | 'labor_mode'>
/** why an action would leave the shop as it is, or null */
export function already(action: ActionName, to: Choice | undefined, now: Now): string | null {
  if (action === 'switch_mode' && now.mode === to) return `Your shop ${to === 'buy' ? 'buys frozen' : 'makes its own'} already.`
  if (action === 'buy_machine' && now.labor_mode === 'machine') return 'You own a machine already.'
  return null
}

export const STATIONS: Record<Station, string> = { fold: 'Folding', steam: 'Steaming', serve: 'Serving' }
export const INGREDIENTS = { pork: 'Pork', flour: 'Flour', cabbage: 'Cabbage', seasoning: 'Seasoning', gas: 'Fuel', rent_energy: 'Kitchen costs' } as const

/** "pork +20%, fuel -10%", or nothing when no price is moved */
export const movedPrices = (shocks: Record<string, number>) => Object.entries(shocks).filter(([, v]) => v !== 0)
  .map(([k, v]) => `${INGREDIENTS[k as keyof typeof INGREDIENTS]?.toLowerCase() ?? k} ${signed(v)}`).join(', ')

/** a message for anything thrown by api.ts, as a sentence of its own */
export function problem(e: unknown): string {
  if (e instanceof Error && 'status' in e && (e.status === 0 || Number(e.status) >= 502)) return "Can't reach the app's server."
  return capital(plain(e instanceof Error ? e.message : String(e), NAMES)).replace(/[^.!?]$/, '$&.')
}

/** why a form didn't save. it stays as it was, so it can be sent again */
export const notSaved = (e: unknown) =>
  e instanceof Error && 'status' in e && e.status === 0 ? "Couldn't save, check your connection and try again." : `Couldn't save that. ${problem(e)}`

const SERIES: Record<string, string> = { APU0000FD4101: 'pork', APU0000701111: 'flour', WPU01130211: 'cabbage', APUS49A74714: 'fuel' }
/** "2026-10" -> "October 2026" */
export const month = (ym: string) =>
  new Date(`${ym}-01T12:00:00`).toLocaleString('en-US', { month: 'long', year: 'numeric' })

/** the cost model's notes (backend/cost.py passthrough_move), in plain words */
export function note(n: string): string {
  const ids = (s: string) => s.split(', ').map((id) => SERIES[id] ?? id).join(', ')
  let m = n.match(/^no ingredient move has passed through yet \((\d{4}-\d{2}) is not after (\d{4}-\d{2})\)$/)
  if (m) return `Your case price is from ${month(m[2])}. The supplier hasn't passed on newer store prices yet.`
  m = n.match(/^(\d{4}-\d{2}): no fred data for (.+), skipped \(not filled\)$/)
  if (m) return `No store prices for ${ids(m[2])} in ${month(m[1])}. That month is skipped, not guessed.`
  m = n.match(/^(\d{4}-\d{2}): no fred data for (.+), passthrough left blank$/)
  if (m) return `No store prices for ${ids(m[2])} in ${month(m[1])}, so frozen can't be priced.`
  return plain(n, NAMES)
}

/** what a price change does to the cheapest plan, one short line each; none without one */
export function shockLines(p: OptimizeResult): string[] {
  if (p.full_hit_week === null) return []
  return [
    p.best === p.best_today ? `Cheapest plan stays: ${PLAN[p.best]}.` : `Switch to: ${PLAN[p.best]}.`,
    p.full_hit_week === 1 ? 'Full effect right away.' : `Full effect in week ${p.full_hit_week}.`,
    p.headroom_pct === null ? "Today's cheapest plan holds, even at +200%." : `Today's cheapest plan loses at ${signed(p.headroom_pct)} on all six prices.`,
  ]
}

/** the break-even before and after a price change; null = the two never cost the same */
export function breakEvenMove(how: string, { before, after }: { before: number | null; after: number | null }, moved: boolean): string {
  const [was, now] = [before, after].map((q) => (q === null ? 'never' : whole(q)))
  const unit = after === null ? '' : ' a day'
  return `${capital(how)} break-even: ${was === now ? '' : `${was} → `}${now}${unit}${moved && was === now ? ', no change' : ''}`
}

/** how long the first ingredient to run out lasts; Infinity = the recipe uses none of them */
export const stockFor = (weeks: number) =>
  weeks === 0 || weeks === Infinity ? 'No stock' : weeks < 0.5 ? 'Under a week of stock' : weeks < 1.5 ? '1 week of stock' : `${whole(weeks)} weeks of stock`

export const lagFor = (months: number) => (months === 0 ? 'no supplier delay' : `${whole(months)}-month supplier delay`)

export const RESPONSES: Record<string, string> = {
  absorb: 'keep the menu price',
  raise_menu_price: 'raise the menu price',
  change_recipe: 'change the recipe',
  switch_mode: 'switch between making and buying',
}
const RECIPE_WORDS: Record<string, string> = { pork_g: 'pork', cabbage_g: 'cabbage', wrapper_g: 'flour', other_filling_g: 'seasoning' }

/** one decision in a short plain phrase, e.g. "Order 20 lb of pork" */
export function phrase(action: string, inputs: Record<string, unknown>): string {
  const recipe = () =>
    Object.entries(RECIPE_WORDS)
      .filter(([k]) => typeof inputs[k] === 'number')
      .map(([k, w]) => `${w} ${commas(String(inputs[k]))} g`)
      .join(', ')
  const to = inputs.to === 'make' ? 'making' : 'buying'
  switch (action) {
    case 'buy_machine':
      return inputs.also_make ? 'Buy machine and switch to making' : ACTIONS.buy_machine
    case 'switch_mode':
      return `Switch to ${to}`
    case 'change_recipe':
      return `Change the recipe: ${recipe()}`
    case 'change_rule':
      return `Change the pork rule to at least ${shown({ value: Number(inputs.min_pork_share), unit: 'fraction' })}`
    case 'order_supplies':
      return `Order ${commas(String(inputs.lbs))} lb of ${inputs.ingredient}`
    case 'respond_to_shock': {
      const shocks = movedPrices(Object.fromEntries(Object.entries((inputs.shocks ?? {}) as Record<string, number>).map(([k, v]) => [k, v * 100])))
      const r = inputs.response
      const what =
        r === 'raise_menu_price' ? `raise the menu price to ${money(Number(inputs.menu_price_per_dumpling))}`
          : r === 'change_recipe' ? `change the recipe: ${recipe()}`
            : r === 'switch_mode' ? `switch to ${to}`
              : RESPONSES.absorb
      return shocks ? `Respond to ${shocks}: ${what}` : capital(what)
    }
    case 'propose_change': {
      const p = phrase(String(inputs.action), (inputs.inputs ?? {}) as Record<string, unknown>)
      return `Suggest: ${p[0].toLowerCase()}${p.slice(1)}`
    }
    default:
      return ACTIONS[action as keyof typeof ACTIONS] ?? action
  }
}

/** what a decision did to one object, e.g. "pork on hand: 4 lb → 9 lb" */
export function oldToNew(o: ChangedObject, assumptions: Assumptions): string {
  return o.values.map(({ key, old, new: now }) => {
    if (key === 'mode') {
      const inUse = (mode: unknown) => (mode === null ? 'not picked yet' : (mode === 'buy') === (o.id === 'frozen') ? 'yes' : 'no')
      return `in use: ${inUse(old)} → ${inUse(now)}`
    }
    if (key === 'labor_mode') return o.type === 'machine' ? 'none → bought' : `by ${old ?? 'hand'} → by ${now}`
    return `${NAMES[key] ?? key}: ${oldNew(old, now, assumptions[key]?.unit ?? '')}`
  }).join(', ')
}

/** when a folding machine beats folding by hand */
export function payback({ qty, until, again, missing }: SweepResult['machine_payback']): string {
  if (missing.length) return `Fill in ${missing.map((k) => NAMES[k] ?? k).join(', ')} to see when the machine pays off.`
  if (qty === null) return 'The machine never gets cheaper than folding by hand.'
  const hand = until === null ? '' : ` From ${whole(until)}${again === null ? '' : ` to ${whole(again)}`} a day, folding by hand is cheaper.`
  if (qty === 0) return `The machine is cheaper than folding by hand from the first dumpling.${hand}`
  return `The machine pays off from ${whole(qty)} dumplings a day. Below that, folding by hand is cheaper.${hand}`
}

/** the fastest whole speed another plan still wins at; null = none does */
export const losingSpeed = ({ flips: { machine_rate_per_hr: rate } }: Pick<OptimizeResult, 'flips'>) => (rate !== null && rate >= 1 ? Math.floor(rate) : null)
/** the plan has changed at this whole number already, so it's under the next one */
export const under = (n: number) => `under ${whole(n + 1)}`
/** how fast the machines for sale say they are, and how slow one has to be to lose. to go after a colon; '' without the listings */
export function speedNote(assumptions: Assumptions, config: Config, plan: OptimizeResult | null): string {
  const [slowest, wenming] = ['machine_slowest_rate_per_hr', 'machine_rate_per_hr'].map((k) => assumptions[k]?.value as number | null | undefined)
  if (!slowest || !wenming) return ''
  const now = config.machine_rate_per_hr ?? wenming
  const listings = `listings say ${whole(slowest)} to ${whole(wenming)} an hour; ${now === wenming ? `we use Wenming's ${whole(wenming)}` : `you set ${commas(String(now))}`}.`
  const speed = plan && losingSpeed(plan)
  if (!speed) return listings
  // by hand has a speed of its own, so it says whose this is
  return `${listings} ${capital(INSTEAD[plan.runner_up])} only wins ${plan.runner_up === 'hand' ? 'if the machine does ' : ''}${under(speed)} an hour${speed + 1 < slowest / 2 ? ', so even the slowest listing wins easily' : ''}.`
}

export const STATUS = { proposed: 'waiting for the owner', approved: 'approved', rejected: 'turned down' } as const

/** a logged decision in one line */
export function what(d: Decision): string {
  if (d.action === 'reject_proposal') return `Turn down suggestion #${d.proposal_id}`
  // by what it did: a shop that made its own by then only got the machine, whatever was asked
  const p = phrase(d.action, d.action === 'buy_machine' ? { also_make: 'mode' in d.changes_json } : d.inputs_json)
  return d.proposal_id === null ? p : `${p} (approving suggestion #${d.proposal_id})`
}

// ---------- your shop (the objects) ----------

/** an object's name on a card or chip; actions and decisions get the same words as the buttons */
export function nameOf(o: { type: string; id: string; name: string }, log: Decision[]): string {
  if (o.type === 'action') return ACTIONS[o.id as ActionName] ?? o.name
  const d = o.type === 'decision' ? log.find((x) => String(x.id) === o.id) : undefined
  return d ? `#${d.id} ${ACTIONS[d.action]}` : o.name
}

export const TYPES: Record<ObjectType, string> = {
  shop: 'Shop',
  ingredient: 'Ingredients',
  recipe: 'Recipe',
  rule: 'Rule',
  supplier: 'Suppliers',
  dumpling: 'Dumplings',
  station: 'Stations',
  price_series: 'Prices',
  role: 'People',
  action: 'Actions',
  step: 'Steps',
  material: 'Made in the kitchen',
  machine: 'Machines',
  decision: 'Decisions',
}

/** the ontology's four groups, and the kinds of object in each */
export const GROUPS: [string, ObjectType[]][] = [
  ['Core', ['shop', 'role', 'decision']],
  ['Production', ['station', 'recipe', 'rule', 'step', 'action', 'machine']],
  ['Materials', ['ingredient', 'supplier', 'material']],
  ['Commercial', ['dumpling', 'price_series']],
]

/** a link read from its own end ("requires Pork") and from the other end ("required by House dumpling") */
export const LINKS: Record<LinkName, [string, string]> = {
  requires: ['requires', 'required by'],
  priced_by: ['price from', 'price of'],
  pays: ['pays', 'paid by'],
  supplies: ['supplies', 'supplied by'],
  can_do: ['can', 'done by'],
  can_approve: ['can approve or turn down', 'approved or turned down by'],
  can_change: ['can change', 'can be changed by'],
  touches: ['touches', 'touched by'],
  applies_to: ['applies to', 'has to follow'],
  has_station: ['has', 'in'],
  feeds: ['feeds', 'fed by'],
  made_at: ['made at', 'makes'],
  makes: ['makes', 'recipe:'],
  has_price: ['price set by', 'sets the price of'],
  installed_at: ['works at', 'has'],
  consumes: ['in:', 'goes into'],
  produces: ['out:', 'comes from'],
  runs_at: ['runs at', 'runs'],
  can_run: ['can run', 'run by'],
  works_at: ['works at', 'worked by'],
  changed: ['changed', 'changed by'],
  responds_to: ['answered a change in', 'answered by'],
}

export const KINDS: Record<ObjectProperty['kind'], string> = {
  sourced: 'sourced',
  observed: 'counted',
  assumed: 'my choice',
  'my choice': 'my choice',
  decided: 'set by a decision',
  rule: 'how the app works',
}

const MORE_LABELS: Record<string, string> = { latest_price: 'latest reading', active: 'in use now', description: 'what it does', inputs: 'what you fill in' }
export const propLabel = (key: string) => LABELS[key] ?? MORE_LABELS[key] ?? key.replace(/_/g, ' ')

/** a property's value in words; yes/no for the supplier in use */
export const propValue = (p: ObjectProperty) =>
  typeof p.value === 'boolean' ? (p.value ? 'yes' : 'no') : showValue({ value: p.value, unit: p.unit })
