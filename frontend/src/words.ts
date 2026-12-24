// Plain-English words for the screen: setting names, units, roles, actions and the headline.
import type { ActionName, Assumption, Assumptions, ChangedObject, Choice, Decision, LinkName, ObjectProperty, ObjectType, Role, Station, Summary, SweepResult } from './types'

/** every key in data/assumptions.json, in words a restaurant owner uses */
export const LABELS: Record<string, string> = {
  pork_g: 'pork in each dumpling',
  cabbage_g: 'cabbage in each dumpling',
  wrapper_g: 'flour in each wrapper',
  wrapper_dough_g: 'dough in each wrapper, flour and water',
  other_filling_g: 'seasoning: soy, sesame oil, wine, hoisin, ginger, scallion',
  fold_rate_per_hr: 'dumplings one person folds an hour',
  wage_hr: 'hourly pay for a folder',
  min_shift_hours: 'shortest shift a folder is paid for',
  folders: 'people folding by hand at once',
  machine_price: 'price of a folding machine',
  machine_rate_per_hr: 'dumplings the machine folds an hour',
  machine_life_years: 'years the machine lasts',
  machine_setup_clean_hours_per_day: 'time to set up and clean the machine',
  machine_maintenance_pct_per_year: "machine upkeep a year, as a share of its price",
  waste_pct: 'share of ingredients thrown out',
  rent_energy_per_day: 'kitchen rent, energy and water a day',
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
  learning_rate: 'how much faster folders get with practice',
  inventory_pork_lbs: 'pork on hand',
  inventory_flour_lbs: 'flour on hand',
  inventory_cabbage_lbs: 'cabbage on hand',
  qty_per_day: 'dumplings a day',
  menu_price_per_dumpling: 'menu price per dumpling',
  target_margin: 'margin you aim for',
  first_batch: 'dumplings folded before the fold speed was timed',
  orders_per_hour: 'orders each hour',
  dumplings_per_order: 'dumplings in an order',
  steamer_capacity: 'dumplings the steamer holds',
  steam_minutes: 'minutes to steam a batch',
  steam_max_wait_minutes: 'longest wait before a part-full steamer goes in',
  serve_minutes_per_order: 'minutes to plate and hand over an order',
  fold_cv_new: "how much a new folder's speed varies",
  fold_cv_hand: "how much an experienced folder's speed varies",
  fold_cv_machine: 'how much machine folding speed varies',
  serve_cv: 'how much serving time varies',
  labor_mode: 'folding by hand or by machine',
}

/** what the make and buy costs are worked out from (shown on hover) */
export const FOLD_FROM = {
  hand: ['fold_rate_per_hr', 'wage_hr', 'min_shift_hours', 'folders'],
  machine: ['machine_price', 'machine_life_years', 'open_days_per_year', 'machine_maintenance_pct_per_year', 'machine_rate_per_hr',
    'wage_hr', 'machine_setup_clean_hours_per_day'],
}
export const MAKE_FROM = ['pork_g', 'wrapper_g', 'cabbage_g', 'other_filling_g', 'waste_pct', 'rent_energy_per_day', 'delivery_miles', 'truck_mpg', 'make_deliveries_per_week']
export const BUY_FROM = ['buy_case_price', 'buy_case_count', 'buy_dumpling_g', 'pork_g', 'cabbage_g', 'wrapper_g',
  'wrapper_dough_g', 'other_filling_g', 'passthrough_pct', 'passthrough_lag_months',
  'delivery_miles', 'truck_mpg', 'buy_deliveries_per_week']

/** what one of your dumplings weighs, water in the dough included */
export const FINISHED = ['pork_g', 'cabbage_g', 'wrapper_dough_g', 'other_filling_g']

export const workedOut = (keys: string[]) =>
  `Worked out from: ${keys.map((k) => LABELS[k] ?? k).join(', ')}, and the latest store prices.`

/** swap setting names inside a server message for plain words */
export const plain = (message: string) =>
  message.replace(/\b[a-z]+(?:_[a-z0-9]+)+\b/g, (k) => LABELS[k] ?? (ROLES as Record<string, string>)[k]?.toLowerCase() ?? k)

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
  min: 'minutes',
  'YYYY-MM': '',
  'hours/shift': 'hours',
  'hours/day': 'hours a day',
  count: '',
  'index (1982=100)': '(100 = the price in 1982)',
}
const MONEY_UNITS: Record<string, string> = {
  USD: '', 'USD/hr': ' an hour', 'USD/day': ' a day', 'USD/case': ' a case', 'USD/lb': ' a lb', 'USD/gal': ' a gallon', 'USD/dumpling': ' a dumpling',
}

export const money = (n: number) => `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
export const whole = (n: number) => Math.round(n).toLocaleString('en-US')
export const pct = (fraction: number) => `${Math.round(fraction * 100)}%`

/** the menu price less what a dumpling costs, e.g. "keep $0.50 a dumpling, $100 a day" */
export function margin(price: number, cost: number, qtyPerDay: number | null): string {
  const each = price - cost
  const day = qtyPerDay === null ? '' : `, $${whole(Math.abs(each * qtyPerDay))} a day`
  return `${each < 0 ? 'lose' : 'keep'} ${money(Math.abs(each))} a dumpling${day}`
}

/** one assumption's value with its unit, e.g. "$16.45 an hour", "70%", "8.5 g per dumpling" */
export function showValue(a: Pick<Assumption, 'value' | 'unit'>): string {
  const { value: v, unit } = a
  if (v === null) return 'not filled in yet'
  if (Array.isArray(v)) return `${v.join(', ')} ${UNIT_WORDS[unit] ?? unit}`
  if (typeof v === 'string') return v
  if (unit in MONEY_UNITS) return money(v) + MONEY_UNITS[unit]
  if (unit === 'fraction') return pct(v)
  return `${v.toLocaleString('en-US')} ${UNIT_WORDS[unit] ?? unit}`.trim()
}

/** hover text for a number that comes straight from your list */
export function sourceOf(key: string, a: Assumption | undefined): string {
  if (!a) return LABELS[key] ?? key
  const where = a.kind === 'sourced' ? 'Source' : 'Your choice'
  return `${LABELS[key] ?? key}: ${showValue(a)}. ${where}: ${a.source}`
}

export const SIDE: Record<Choice | 'tie', string> = {
  make: 'making your own',
  buy: 'buying from the supplier',
  tie: 'making and buying cost the same',
}

/** the answer at the top of the page: where making beats buying, by machine and by hand, one short line each. the machine
 *  gets a line when it is the way to fold that beats buying first */
export function headline(s: Summary, qtyPerDay: number | null): string[] {
  const names = (keys: string[]) => keys.map((k) => LABELS[k] ?? k).join(', ')
  if (s.cheaper === null)
    return [s.missing.length ? `Fill in ${names(s.missing)} to see whether making or buying is cheaper.` : 'Not enough to compare making and buying yet.']
  // buying wins at low volumes, where making's fixed costs are spread thin, unless today's cheaper side says otherwise
  const flipped = ({ cheaper, break_even_qty: at }: Pick<Summary, 'cheaper' | 'break_even_qty'>) =>
    at !== null && qtyPerDay !== null && ((cheaper === 'make' && qtyPerDay < at) || (cheaper === 'buy' && qtyPerDay > at))
  const { hand } = s
  const byHand = hand.cheaper === null ? `By hand, fill in ${names(hand.missing)} to compare.`
    : hand.break_even_qty === null ? `By hand, ${hand.cheaper === 'buy' ? 'buying' : 'making'} wins at any volume.`
      : `By hand, buying wins ${flipped(hand) ? 'above' : 'until'} ${whole(hand.break_even_qty)}.`
  if ((s.break_even_fold ?? s.fold) !== 'machine') return [byHand]
  return [s.break_even_qty === null ? `Machine ${s.cheaper === 'buy' ? 'loses to buying' : 'wins'} at any volume.`
    : `Machine wins ${flipped(s) ? 'below' : 'above'} ${whole(s.break_even_qty)} a day.`, byHand]
}

export const ROLES: Record<Role, string> = { owner: 'Owner', kitchen_manager: 'Kitchen manager', prep_cook: 'Prep cook' }

/** copy of the can_do links (backend/ontology.py ACTIONS), only to grey out buttons; the server still checks every request */
export const ALLOWED: Record<ActionName, Role[]> = {
  buy_machine: ['owner'],
  switch_mode: ['owner'],
  respond_to_shock: ['owner'],
  change_recipe: ['owner', 'kitchen_manager'],
  order_supplies: ['owner', 'kitchen_manager'],
  propose_change: ['owner', 'kitchen_manager', 'prep_cook'],
}

export const ACTIONS: Record<ActionName | 'reject_proposal', string> = {
  buy_machine: 'Buy a folding machine',
  switch_mode: 'Switch between making and buying',
  respond_to_shock: 'Respond to the price change',
  change_recipe: 'Change the recipe',
  order_supplies: 'Order supplies',
  propose_change: 'Suggest a change to the owner',
  reject_proposal: 'Turn down a suggestion',
}

/** why a button is greyed out, or null if this role may press it */
export function blockedReason(action: ActionName, role: Role | null): string | null {
  if (role === null) return 'Pick your role under “Who are you?” first.'
  if (ALLOWED[action].includes(role)) return null
  const who = ALLOWED[action].map((r) => ROLES[r].toLowerCase())
  return `Only the ${who.join(' or ')} can do this.`
}

export const STATIONS: Record<Station, string> = { fold: 'Folding', steam: 'Steaming', serve: 'Serving' }
export const INGREDIENTS = { pork: 'Pork', flour: 'Flour', cabbage: 'Cabbage', gas: 'Fuel' } as const

/** a message for anything thrown by api.ts */
export function problem(e: unknown): string {
  if (e instanceof Error && 'status' in e && e.status === 0) return "Can't reach the app's server. Is it running?"
  return plain(e instanceof Error ? e.message : String(e))
}

const SERIES: Record<string, string> = { APU0000FD4101: 'pork', APU0000701111: 'flour', WPU01130211: 'cabbage', GASREGW: 'fuel' }
/** "2026-10" -> "October 2026" */
export const month = (ym: string) =>
  new Date(`${ym}-01T12:00:00`).toLocaleString('en-US', { month: 'long', year: 'numeric' })

/** the cost model's notes (backend/cost.py passthrough_move), in plain words */
export function note(n: string): string {
  const ids = (s: string) => s.split(', ').map((id) => SERIES[id] ?? id).join(', ')
  let m = n.match(/^no ingredient move has passed through yet \((\d{4}-\d{2}) is not after (\d{4}-\d{2})\)$/)
  if (m) return `The supplier's case price hasn't followed store prices yet: your case price is from ${month(m[2])}, and the store prices it follows only go up to ${month(m[1])}.`
  m = n.match(/^(\d{4}-\d{2}): no fred data for (.+), skipped \(not filled\)$/)
  if (m) return `There are no store prices for ${ids(m[2])} in ${month(m[1])}, so that month is skipped, not guessed.`
  m = n.match(/^(\d{4}-\d{2}): no fred data for (.+), passthrough left blank$/)
  if (m) return `There are no store prices for ${ids(m[2])} in ${month(m[1])}, so how much the supplier passes on can't be worked out.`
  return plain(n)
}

/** the break-even before and after a price change; null = the two never cost the same */
export function breakEvenMove(how: string, { before, after }: { before: number | null; after: number | null }, moved: boolean): string {
  const [was, now] = [before, after].map((q) => (q === null ? 'none' : whole(q)))
  if (!moved) return `Move a slider: break-even by ${how} is ${was}${before === null ? '' : ' a day'} now.`
  if (was === now) return `Break-even by ${how} stays at ${now}${after === null ? '' : ' a day'}.`
  return `Break-even by ${how} moves from ${was} to ${now}${after === null ? '' : ' a day'}.`
}

/** how long the first ingredient to run out lasts, as the start of a sentence; Infinity = the recipe uses none of them */
export const stockFor = (weeks: number) =>
  weeks === 0 || weeks === Infinity ? 'No stock' : weeks < 0.5 ? 'Less than a week of stock' : weeks < 1.5 ? 'A week of stock' : `${whole(weeks)} weeks of stock`

export const lagFor = (months: number) => (months === 0 ? 'right away' : months === 1 ? 'after a month' : `after ${months} months`)

export const RESPONSES: Record<string, string> = {
  absorb: 'keep prices as they are',
  raise_menu_price: 'raise the menu price',
  change_recipe: 'change the recipe',
  switch_mode: 'switch between making and buying',
}
const RECIPE_WORDS: Record<string, string> = { pork_g: 'pork', cabbage_g: 'cabbage', wrapper_g: 'flour', other_filling_g: 'other filling' }

/** one decision in a short plain phrase, e.g. "Order 20 lb of pork" */
export function phrase(action: string, inputs: Record<string, unknown>): string {
  const recipe = () =>
    Object.entries(RECIPE_WORDS)
      .filter(([k]) => typeof inputs[k] === 'number')
      .map(([k, w]) => `${w} ${inputs[k]} g`)
      .join(', ')
  const to = inputs.to === 'make' ? 'making' : 'buying'
  switch (action) {
    case 'buy_machine':
      return 'Buy a folding machine'
    case 'switch_mode':
      return `Switch to ${to}`
    case 'change_recipe':
      return `Change the recipe: ${recipe()}`
    case 'order_supplies':
      return `Order ${inputs.lbs} lb of ${inputs.ingredient}`
    case 'respond_to_shock': {
      const shocks = Object.entries((inputs.shocks ?? {}) as Record<string, number>)
        .filter(([, v]) => v !== 0)
        .map(([k, v]) => `${INGREDIENTS[k as keyof typeof INGREDIENTS]?.toLowerCase() ?? k} ${v > 0 ? '+' : ''}${Math.round(v * 100)}%`)
      const r = inputs.response
      const what =
        r === 'raise_menu_price' ? `raise the menu price to ${money(Number(inputs.menu_price_per_dumpling))}`
          : r === 'change_recipe' ? `change the recipe: ${recipe()}`
            : r === 'switch_mode' ? `switch to ${to}`
              : RESPONSES.absorb
      return `Respond to ${shocks.length ? shocks.join(', ') : 'no price change'}: ${what}`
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
    if (key === 'labor_mode') return o.type === 'machine' ? 'none → bought' : `folding: by ${old ?? 'hand'} → by ${now}`
    const show = (value: Assumption['value']) => showValue({ value, unit: assumptions[key]?.unit ?? '' })
    return `${LABELS[key] ?? key}: ${show(old)} → ${show(now)}`
  }).join(', ')
}

/** when a folding machine beats folding by hand */
export function payback({ qty, missing }: SweepResult['machine_payback']): string {
  if (missing.length) return `Fill in ${missing.map((k) => LABELS[k] ?? k).join(', ')} to see when a folding machine pays for itself.`
  if (qty === null) return `A folding machine wouldn't pay for itself at any number of dumplings a day.`
  if (qty === 0)
    return `A folding machine pays for itself from the first dumpling a day: owning, running and cleaning it costs less than paying someone for a whole folding shift.`
  return `A folding machine pays for itself at ${whole(qty)} dumplings a day. Below that, folding by hand costs less.`
}

export const STATUS = { proposed: 'waiting for the owner', approved: 'approved', rejected: 'turned down' } as const

/** a logged decision in one line */
export function what(d: Decision): string {
  if (d.action === 'reject_proposal') return `Turn down suggestion #${d.proposal_id}`
  const p = phrase(d.action, d.inputs_json)
  return d.proposal_id === null ? p : `${p} (approving suggestion #${d.proposal_id})`
}

// ---------- your shop (the objects) ----------

/** an object's name on a card or chip; decisions get the same words as the rest of the page */
export function nameOf(o: { type: string; id: string; name: string }, log: Decision[]): string {
  const d = o.type === 'decision' ? log.find((x) => String(x.id) === o.id) : undefined
  return d ? `#${d.id} ${ACTIONS[d.action]}` : o.name
}

export const TYPES: Record<ObjectType, string> = {
  shop: 'Your shop',
  ingredient: 'Ingredients',
  recipe: 'Recipe',
  supplier: 'Suppliers',
  dumpling: 'Frozen dumpling',
  station: 'Kitchen steps',
  price_series: 'Price records',
  role: 'People',
  action: 'What people can do',
  machine: 'Machines',
  decision: 'Decisions',
}

/** a link read from its own end ("uses Pork") and from the other end ("used in House dumpling") */
export const LINKS: Record<LinkName, [string, string]> = {
  uses: ['uses', 'used in'],
  priced_by: ['price from', 'price of'],
  bought_from: ['bought from', 'sells'],
  sells: ['sells', 'sold by'],
  can_do: ['can', 'done by'],
  can_change: ['can change', 'can be changed by'],
  installed_at: ['works at', 'has'],
  changed: ['changed', 'changed by'],
  responds_to: ['answered a change in', 'answered by'],
}

export const KINDS: Record<ObjectProperty['kind'], string> = {
  sourced: 'from a source',
  observed: 'counted',
  assumed: 'your guess',
  'my choice': 'your choice',
  decided: 'set by a decision',
  rule: 'how the app works',
}

const MORE_LABELS: Record<string, string> = { latest_price: 'latest reading', active: 'in use now', description: 'what it does', inputs: 'what you fill in', changes: 'what it changes' }
export const propLabel = (key: string) => LABELS[key] ?? MORE_LABELS[key] ?? key.replace(/_/g, ' ')

/** a property's value in words; yes/no for the supplier in use */
export const propValue = (p: ObjectProperty) =>
  typeof p.value === 'boolean' ? (p.value ? 'yes' : 'no') : showValue({ value: p.value, unit: p.unit })
