// Shapes of every backend API response. Stored *_json columns arrive already parsed.

export type Role = 'owner' | 'kitchen_manager' | 'prep_cook'
export type Choice = 'make' | 'buy'
export type Ingredient = 'pork' | 'flour' | 'cabbage'
export type ShockInput = Ingredient | 'seasoning' | 'gas' | 'rent_energy'
/** fractions: 0.2 = +20%; unshocked inputs stay flat */
export type Shocks = Partial<Record<ShockInput, number>>
export type PriceSeriesId = 'APU0000FD4101' | 'APU0000701111' | 'APU0000703112' | 'WPU01130211' | 'APUS49A74714'

// ---------- errors ----------

/** POST routes merge this into their result */
export interface Ok {
  ok: true
}

export interface ApiErrorBody {
  ok: false
  error: string
}

// ---------- config sent to sweep / scenario ----------

/** Any assumption key from assumptions.json can be overridden here; unset keys keep the shop's own value. */
export type Config = {
  /** fold by hand (default), by machine, or with both, split by hand_share */
  labor_mode?: 'hand' | 'machine' | 'mixed'
} & { [assumptionKey: string]: number | number[] | string | null | undefined }

// ---------- GET /api/assumptions ----------

export interface Assumption {
  /** a month like "2026-01" for buy_case_price_date, a list for orders_per_hour */
  value: number | number[] | string | null
  unit: string
  kind: 'sourced' | 'observed' | 'assumed' | 'my choice'
  source: string
  note: string
}

export type Assumptions = Record<string, Assumption>

// ---------- GET /api/competitors ----------

/** one item on another place's menu (data/competitors.json) */
export interface Competitor {
  name: string
  city: string
  item: string
  pieces: number
  price: number
  /** price / pieces, to the cent */
  per_piece: number
  dumpling: 'jiaozi' | 'soup dumpling'
  kind: 'sourced'
  url: string
  /** the day the price was read, "2026-01-31" */
  read: string
  /** only when the place may not be open */
  status?: string
}

export interface Competitors extends Ok {
  competitors: Competitor[]
  /** jiaozi only, like ours; null when there are none */
  median_per_piece: number | null
  menu_price: number | null
  /** our menu price's place among the jiaozi and us, 1 = cheapest; null without a menu price */
  rank: number | null
  /** the places the median is from, and us */
  of: number
}

// ---------- GET /api/summary ----------

export interface Summary extends Ok {
  /** what the shop does now */
  mode: Choice
  /** how it folds, if it makes them */
  labor_mode: 'hand' | 'machine'
  /** dumplings per day where buying costs the same as the cheaper way to make */
  break_even_qty: number | null
  /** the same comparison folding only by hand */
  hand: Pick<Summary, 'break_even_qty'>
}

// ---------- GET /api/prices/<series> ----------

export interface PricePoint {
  date: string
  value: number
}

export interface PriceSeries {
  series: PriceSeriesId
  /** "USD/lb", "USD/gal" or "index (1982=100)" */
  unit: string
  points: PricePoint[]
}

// ---------- POST /api/cost/sweep ----------

export interface SweepPoint {
  /** dumplings per day */
  qty: number
  make_per_dumpling: number
  /** null when the passthrough is blank */
  buy_per_dumpling: number | null
  cheaper: Choice | 'tie' | null
}

export interface SweepResult extends Ok {
  points: SweepPoint[]
  /** where the cheaper side switches, linearly interpolated; empty if it never does */
  break_even_qty: number[]
  /** dumplings a day where folding by machine starts to cost less than by hand: 0 = from the first one, null = never
   *  (or some values are missing) */
  machine_payback: { qty: number | null; /** from here by hand costs less again, */ until: number | null; /** up to here; null = for good */ again: number | null; missing: string[] }
  notes: string[]
}

// ---------- POST /api/scenario ----------

export interface ScenarioWeek {
  week: number
  make_per_dumpling: number
  /** null when the passthrough is blank */
  buy_per_dumpling: number | null
}

export interface RunOut {
  lbs_on_hand: number
  lbs_per_week: number
  /** null when the recipe uses none */
  weeks_of_stock: number | null
  /** week the stock hits zero; null if after week 16 */
  run_out_week: number | null
}

export interface Scenario {
  qty_per_day: number
  shocks: Record<ShockInput, number>
  /** weeks 1-16 */
  weeks: ScenarioWeek[]
  run_out: Record<Ingredient, RunOut>
  /** first week the frozen case price carries the shock */
  buy_price_change_week: number
  /** dumplings per day; null if blank or the sides never cross. after = long run, at today's fold rate */
  break_even_qty: { before: number | null; after: number | null }
  learning: Learning
  notes: string[]
}

export interface LearningWeek {
  fold_rate_per_hr: number
  /** paid hours, prep and folding (at least min_shift_hours a folder), spread over the day's dumplings */
  hand_labor_per_dumpling: number
}

/** hand folding only. learning_rate = share of fold time saved per doubling of cumulative volume (0.2 = 80% curve) */
export type Learning =
  | { status: 'computed'; week_1: LearningWeek; week_16: LearningWeek }
  /** learning_rate or first_batch is null: no learning, weeks 1 and 16 are the same */
  | { status: 'not_computed'; missing: string[]; week_1: LearningWeek; week_16: LearningWeek }
  | { status: 'not_applicable'; note: string }

export type ScenarioResult = Ok & Scenario

// ---------- POST /api/optimize (the cheapest plan) ----------

/** buy frozen, make by hand, make with a machine, make with both */
export type Method = 'buy' | 'hand' | 'machine' | 'mixed'
/** in %: 20 = +20%, from -90 to 300 */
export type ShockPct = Record<Ingredient | 'seasoning' | 'fuel' | 'rent_energy', number>

/** anything left out is the shop's own value */
export interface OptimizeRequest {
  /** > 0 */
  qty_per_day?: number
  /** > 0 */
  menu_price?: number
  shocks?: Partial<ShockPct>
  config?: Config
}

/** what making one dumpling costs, part by part, in USD. the food includes what's wasted */
export interface MakeParts {
  pork: number
  flour: number
  cabbage: number
  seasoning: number
  /** by hand the rest of the folder's paid shift; by machine its operator, setup and cleaning */
  folding: number
  /** labor too: making dough and filling and cleaning up */
  prep: number
  rent_energy: number
  /** gas for the ingredient runs */
  delivery: number
}
/** the parts of each way's cost; they add up to costs */
export interface Breakdown {
  /** food: our recipe's ingredients, matched by weight, as the supplier passes them on. supplier: the rest of the case
   * price: their labor, freezer and margin. rent_energy: only with a second steamer, what running the extra ones takes.
   * null when buying's cost is blank */
  buy: { food: number; supplier: number; delivery: number; rent_energy?: number } | null
  hand: MakeParts
  /** machine: its price over its life, plus upkeep */
  machine: MakeParts & { machine: number }
  /** hand_share of them by hand, the rest by machine; null when that's none or all of them */
  mixed: (MakeParts & { machine: number }) | null
}

/** what opening the shop costs and how the profit pays it back */
export interface Opening {
  /** USD by setting: the setup_ ones, machine_price when the cheapest plan uses the machine, and steamer_price for all the
   *  steamers after the first when there are any */
  items: Record<string, number>
  total: number
  /** from the profit left after shop rent and one front worker (cover); null when nothing is, or cover is null */
  payback_months: number | null
}

export interface OptimizeResult extends Ok {
  qty_per_day: number
  menu_price: number
  shocks: ShockPct
  /** per dumpling once the shocks have fully hit; buy is null when the passthrough is blank, mixed when hand_share is 0 or 1 */
  costs: { buy: number | null; hand: number; machine: number; mixed: number | null }
  staff: {
    /** people folding by hand, as asked */
    folders: number
    /** by hand, a dumpling: the same as costs.hand */
    cost: number
    /** whole dumplings they can prep for and fold by hand, each working max_shift_hours */
    most_per_day: number
    /** the people the cost by hand counts at this volume: more than folders when it's more than they can fold */
    needed: number
  }
  breakdown: Breakdown
  /** the same with no shock */
  breakdown_today: Breakdown
  best: Method
  /** the cheapest plan with no shock */
  best_today: Method
  runner_up: Method
  /** what the cheapest plan saves a dumpling over the runner-up, in USD and as a share of the runner-up's cost */
  gap: { usd: number; share: number }
  /** a fraction of the menu price, before shop rent and front staff */
  margin: number
  keep_per_dumpling: number
  profit_per_day: number
  profit_per_year: number
  /** what it costs to open the shop, paid once; null when one of those settings is blank */
  setup: Opening & {
    /** the same shop opened for the least: a place that was a restaurant already */
    lean: Opening
    /** its price on its own, against the cheapest way without it. saves_per_day is under 0 when the machine costs more,
     *  and then payback_days is null */
    machine: { vs: 'buy' | 'hand'; saves_per_day: number; payback_days: number | null }
  } | null
  /** the volume from which the cheapest plan's profit pays the shop's lease and one front worker, all the hours it's open.
   *  qty is null when none up to 10,000 a day does; all of it is when the lease or the hours are blank */
  cover: { qty: number | null; lease_per_day: number; worker_per_day: number } | null
  /** dumplings a day where each way of making costs the same as buying; null if never */
  break_even_qty: { hand: number | null; machine: number | null }
  /** where the cheapest plan changes, the rest staying as it is; null = it doesn't. The first two are null too when the
   *  runner-up is mixed: they'd make that dearer as well */
  flips: {
    /** machine best only: the operator's paid hours a day from which the runner-up wins */
    operator_hours: number | null
    /** machine best only: dumplings an hour below which the runner-up wins */
    machine_rate_per_hr: number | null
    /** the nearest volume below this one where another plan wins, and which */
    under_qty: { qty: number; to: Method } | null
  }
  /** the cheapest plan with the machine's operator paid by the minute, and paid shift_hours a day at least, like a folder;
   *  the same whichever of the two the plan itself was asked with */
  operator: { by_minute: Method; on_shift: Method; shift_hours: number }
  /** smallest rise in every price together that changes today's cheapest plan, in %; negative = a drop does; null = none from -50 to 200 */
  headroom_pct: number | null
  /** first week every cost is at the shocked price; null with no shock */
  full_hit_week: number | null
}

/** POST /api/optimize/many: the answers in the order asked */
export interface OptimizeManyResult extends Ok {
  results: Omit<OptimizeResult, 'ok'>[]
}

// ---------- POST /api/simulate (30 service days) ----------

export type Station = 'fold' | 'steam' | 'serve'

/** over the simulated days */
export interface Range {
  avg: number
  min: number
  max: number
}

export interface StationRanges {
  /** share of capacity used over the day, of all the steamers together; a half-full batch counts half */
  utilization: Range
  /** share of the day the station was running; by hand, of all the folders' time, and of all the steamers' */
  busy: Range
  max_queue: Range
  queue_unit: 'dumplings' | 'orders'
  avg_wait_minutes: Range
  /** dumplings for fold and steam, orders for serve */
  processed: Range
}

export interface SimulationResult extends Ok {
  mode: 'hand' | 'machine'
  /** the first day's; each day after it adds 1 */
  seed: number
  days: number
  /** by hand and to order only: the folder's practice. null otherwise */
  practice: 'experienced' | 'new' | null
  /** the fold rate used, dumplings an hour */
  fold_rate_per_hr: number
  /** how much fold times vary (std / mean), for this folder or the machine */
  fold_cv: number
  service_minutes: number
  /** folded before opening, or as orders come in */
  fold_ahead: boolean
  /** the stations in the order the shop's feeds links put them */
  order: Station[]
  /** what is folded when the doors open and the hours that took, by hand all folders together; null when folding to order */
  folded_stock: { at_open: Range; hours: Range } | null
  /** fold is null when it is done before opening */
  stations: { fold: StationRanges | null; steam: StationRanges; serve: StationRanges }
  /** the station using the largest share of its capacity, on average */
  bottleneck: Station
  orders_ordered: Range
  /** by closing time; the rest stay unserved */
  orders_served: Range
  orders_unserved: Range
}

// ---------- decisions (the append-only log) ----------

export type ActionName =
  | 'buy_machine'
  | 'switch_mode'
  | 'respond_to_shock'
  | 'change_recipe'
  | 'change_rule'
  | 'order_supplies'
  | 'propose_change'

export type RecipeChange = Partial<Record<'pork_g' | 'cabbage_g' | 'wrapper_g' | 'other_filling_g', number>>

export interface ActionInputs {
  buy_machine: { /** switch to making in the same decision; a shop that makes its own already just gets the machine */ also_make?: boolean }
  switch_mode: { to: Choice }
  respond_to_shock: { shocks: Shocks } & (
    | { response: 'absorb' }
    | { response: 'raise_menu_price'; menu_price_per_dumpling: number }
    | ({ response: 'change_recipe' } & RecipeChange)
    | { response: 'switch_mode'; to: Choice }
  )
  change_recipe: RecipeChange
  change_rule: { /** the least pork, 0 to 1 of all the filling by weight */ min_pork_share: number }
  order_supplies: { ingredient: Ingredient; lbs: number }
  propose_change: { action: Exclude<ActionName, 'propose_change'>; inputs?: Record<string, unknown> }
}

export interface NotComputed {
  status: 'not_computed'
  /** assumption keys that are null */
  missing: string[]
}

export interface ExpectedComputed {
  status: 'computed'
  qty_per_day: number
  make_per_dumpling: number
  buy_per_dumpling: number | null
  cheaper: Choice | 'tie' | null
  break_even_qty: number | null
  notes: string[]
  /** respond_to_shock only, or a suggestion of it */
  scenario?: Scenario | NotComputed
}

export type Expected = ExpectedComputed | NotComputed

export interface Decision {
  id: number
  action: ActionName | 'reject_proposal'
  role: Role
  at: string
  reason: string
  status: 'applied' | 'proposed' | 'rejected'
  /** set on the row that approved or rejected a proposal */
  proposal_id: number | null
  inputs_json: Record<string, unknown>
  /** shop state this decision changed */
  changes_json: Record<string, unknown>
  /** every value used, after the change; for a suggestion, the shop as it was */
  config_json: Record<string, number | number[] | string | null>
  /** latest saved csv price per series at that moment */
  prices_json: Record<string, PricePoint>
  /** what the decision leads to; for a suggestion, what approving it right then would */
  expected_json: Expected
  /** propose_change rows only */
  proposal_status?: 'proposed' | 'approved' | 'rejected'
}

export interface ActionRequest<A extends ActionName> {
  role: Role
  /** required, non-empty */
  reason: string
  /** the same one again is saved once and gets the same answer, for when the first answer got lost */
  request_id?: string
  inputs?: ActionInputs[A]
}

/** an object a decision changed. old is null when it was never set, like labor_mode by hand */
export interface ChangedObject extends ObjectRef {
  values: { key: string; old: Assumption['value']; new: Assumption['value'] }[]
}

export interface ActionResult extends Ok {
  decision_id: number
  status: 'applied' | 'proposed'
  changes: Record<string, unknown>
  /** empty when nothing in the shop changed: a suggestion, or taking the hit */
  changed: ChangedObject[]
  expected: Expected
}

export interface ProposalRequest {
  role: Role
  reason: string
  /** as in ActionRequest */
  request_id?: string
}

export interface RejectResult extends Ok {
  decision_id: number
  status: 'rejected'
  changed: ChangedObject[]
}

// ---------- GET /api/objects (the shop as objects, read only) ----------

export type ObjectType =
  | 'shop'
  | 'ingredient'
  | 'recipe'
  /** a limit an action checks; id is the setting that holds it */
  | 'rule'
  | 'supplier'
  | 'dumpling'
  | 'station'
  | 'price_series'
  | 'role'
  /** something a role can do; id is the action name */
  | 'action'
  /** a piece of the work, from ordering to serving */
  | 'step'
  /** what a step makes on the way: dough, filling */
  | 'material'
  /** made by buy_machine */
  | 'machine'
  /** one per logged decision; id is the decision id */
  | 'decision'
export type LinkName =
  | 'requires'
  | 'priced_by'
  /** step -> the price of the gas for its trip */
  | 'pays'
  | 'supplies'
  | 'can_do'
  /** role -> propose_change: who answers suggestions, yes or no */
  | 'can_approve'
  /** action -> a type of object it can change (type 'type', id = the object type) */
  | 'can_change'
  /** action -> the station it changes */
  | 'touches'
  /** rule -> the action that checks it */
  | 'applies_to'
  | 'has_station'
  /** station -> the station its work goes to next */
  | 'feeds'
  | 'made_at'
  /** recipe -> the dumpling it's for */
  | 'makes'
  /** dumpling -> the object that holds its price, properties.settings = which setting */
  | 'has_price'
  | 'installed_at'
  /** step -> what goes in, step -> what comes out */
  | 'consumes'
  | 'produces'
  /** step -> the station it's done at, properties.settings = the ones that time it */
  | 'runs_at'
  /** role -> step, only to show: it permits nothing */
  | 'can_run'
  | 'works_at'
  /** decision -> what it changed, properties.keys = the values it set */
  | 'changed'
  /** respond_to_shock decision -> the price series it shocked, properties.shock = the fraction */
  | 'responds_to'

export interface ObjectTypes extends Ok {
  /** in the order they were made */
  types: (Omit<ObjectList, 'ok'> & { count: number })[]
}

export interface ObjectRef {
  type: ObjectType
  id: string
  name: string
}

export interface ObjectList extends Ok {
  type: ObjectType
  objects: ObjectRef[]
}

export interface ObjectProperty {
  key: string
  value: number | number[] | string | boolean | null
  unit: string
  /** "decision #N" once a decision set it */
  source: string
  kind: Assumption['kind'] | 'decided' | 'rule'
}

export interface ObjectLink {
  link_name: LinkName
  /** the object at the other end; 'type' for an action's can_change, where id is an object type */
  type: ObjectType | 'type'
  id: string
  /** null when the other end is not an object */
  name: string | null
  /** requires: grams with their source */
  properties: Record<string, unknown>
}

export interface ObjectAction {
  action: ActionName
  /** who may do it */
  roles: Role[]
  /** for the ?role= asked about; null when none was given */
  allowed: boolean | null
}

export interface ObjectDetail extends Ok, ObjectRef {
  properties: ObjectProperty[]
  /** links from this object */
  links_out: ObjectLink[]
  /** links to this object */
  links_in: ObjectLink[]
  actions: ObjectAction[]
  /** decisions that changed or responded to this object, newest first */
  history: ObjectHistory[]
  /** stations only: all of them in the order work moves through, left out when the feeds links don't make one chain */
  order?: ObjectRef[]
}

export interface ObjectHistory {
  id: number
  action: Decision['action']
  role: Role
  at: string
  reason: string
  status: Decision['status']
  link_name: 'changed' | 'responds_to'
  properties: Record<string, unknown>
}

// ---------- POST request bodies ----------

export interface SweepRequest {
  /** dumplings per day */
  quantities: number[]
  config?: Config
}

export interface SimulateRequest {
  config?: Config
  /** default hand */
  mode?: 'hand' | 'machine'
  /** default 0; same seed, same days */
  seed?: number
  /** default true: the day's dumplings are folded before opening, as in the cost model. false = as orders come in */
  fold_ahead?: boolean
  /** default experienced; changes the day only by hand and to order */
  practice?: 'experienced' | 'new'
}

export interface ScenarioRequest {
  shocks: Shocks
  qty_per_day: number
  config?: Config
}
