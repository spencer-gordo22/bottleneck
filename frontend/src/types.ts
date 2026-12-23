// Shapes of every backend API response. Stored *_json and notes columns arrive already parsed.

export type Role = 'operator' | 'production_manager' | 'procurement'
export type Station = 'layup' | 'cure' | 'trim' | 'inspect'
export type OrderStatus = 'open' | 'make_committed' | 'buy_committed'
export type Choice = 'make' | 'buy'
/** 0/1 flags as stored in sqlite */
export type Flag = 0 | 1

/** trim is absent when near_net skips it */
export type PerStation = Partial<Record<Station, number>>

// ---------- errors ----------

/** POST routes merge this into their result */
export interface Ok {
  ok: true
}

export interface ApiErrorBody {
  ok: false
  error: string
}

// ---------- config sent to simulate / sweep / commit_make ----------

/** Any assumption key from assumptions.json can be overridden here; unset keys fall back to the file. */
export type Config = {
  /** cost model: fold by hand (default) or by machine */
  labor_mode?: 'hand' | 'machine'
  /** dumplings per day, for the prediction saved with a decision */
  qty_per_day?: number
  layup_mode?: 'manual' | 'automated'
  near_net?: boolean
  learning_enabled?: boolean
  /** seed for the prediction saved with a make decision */
  seed?: number
} & { [assumptionKey: string]: number | string | boolean | null | undefined }

// ---------- GET /api/orders ----------

export interface Order {
  id: number
  part_type: string
  qty_accepted_needed: number
  due_days: number
  status: OrderStatus
  is_sample: Flag
}

// ---------- GET /api/quotes ----------

export interface PriceTier {
  qty: number
  /** CNY */
  price: number
}

export interface QuoteNotes {
  flags: string[]
  province: string | null
  title: string | null
  url: string | null
  search_query: string | null
}

export interface Quote {
  id: number
  offer_id: string
  supplier: string | null
  city: string | null
  part_type: string | null
  material: string | null
  price_tiers_json: PriceTier[]
  moq: number | null
  lead_days: number | null
  landed_cost_low: number | null
  landed_cost_high: number | null
  verified: Flag
  notes: QuoteNotes | null
  frozen: Flag
}

// ---------- GET /api/runs ----------

export interface Run {
  id: number
  order_id: number
  qty_started: number
  config_json: Config | null
  created_at: string
}

// ---------- GET /api/assumptions ----------

export interface Assumption {
  value: number | null
  unit: string
  kind: 'sourced' | 'observed' | 'assumed'
  source: string
  note: string
  /** only on learning_rate */
  enabled?: boolean
}

export type Assumptions = Record<string, Assumption>

// ---------- GET /api/decisions ----------

/** cost per dumpling, USD; qty is dumplings per day */
export interface MakeCost {
  qty: number
  labor_mode: 'hand' | 'machine'
  per_dumpling: number
  breakdown: { ingredients: number; labor: number; rent_energy: number; waste: number; delivery: number }
  labor_hours_per_day: number
  /** dates of the fred prices used */
  prices_as_of: { pork: string; flour: string; gas: string }
}

export interface BuyCost {
  qty: number
  /** null when the passthrough is blank (an end month has no fred data) */
  per_dumpling: number | null
  breakdown: { case: number; delivery: number; passthrough: number | null }
  /** months as YYYY-MM; ingredient_move is a fraction, null when blank */
  passthrough: { from: string; to: string; ingredient_move: number | null }
  /** e.g. months with no fred data, which are never filled in */
  notes: string[]
}

export type PredictionComputed = { status: 'computed' } & (MakeCost | BuyCost)

export interface PredictionNotComputed {
  status: 'not_computed'
  /** assumption keys, or "config.qty_per_day" */
  missing: string[]
}

/** `{}` on decisions saved before predictions existed */
export type Prediction = PredictionComputed | PredictionNotComputed | Record<string, never>

export interface MakeInputs {
  order_id: number
  config: Config
  yield_used: number
}

export interface BuyInputs {
  order_id: number
  quote_id: number
}

interface DecisionBase {
  id: number
  order_id: number
  assumptions_json: Assumptions
  predicted_json: Prediction
  actor: string
  role: Role
  reason: string | null
  created_at: string
}

export type Decision =
  | (DecisionBase & { choice: 'make'; run_id: number; quote_id: null; inputs_json: MakeInputs })
  | (DecisionBase & { choice: 'buy'; run_id: null; quote_id: number; inputs_json: BuyInputs })

// ---------- GET /api/actions ----------

export interface ActionLogEntry {
  id: number
  at: string
  actor: string
  role: Role | null
  action: 'commit_make' | 'commit_buy' | 'log_five_whys'
  object_type: 'order' | 'decision'
  object_id: number
  before_json: Record<string, unknown> | null
  after_json: Record<string, unknown> | null
  reason: string | null
}

// ---------- POST /api/simulate ----------

export interface SimulationResult extends Ok {
  days_to_finish: number
  good_parts: number
  good_parts_per_day: number
  parts_started: number
  avg_waiting: PerStation
  utilization: PerStation
  busy_minutes: PerStation
  capacity_per_min: PerStation
  bottleneck: Station
  avg_wip: number
  avg_time_in_system: number
  throughput_per_min: number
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
  notes: string[]
}

// ---------- POST action results ----------

export interface CommitMakeResult extends Ok {
  decision_id: number
  run_id: number
  qty_started: number
}

export interface CommitBuyResult extends Ok {
  decision_id: number
}

export interface FiveWhysResult extends Ok {
  five_whys_id: number
}

// ---------- POST request bodies ----------

export interface Who {
  actor: string
  role: Role
}

export interface SimulateRequest {
  order_id: number
  config?: Config
  seed?: number
}

export interface SweepRequest {
  /** dumplings per day */
  quantities: number[]
  config?: Config
}

export interface CommitMakeRequest extends Who {
  order_id: number
  reason: string
  config?: Config
}

export interface CommitBuyRequest extends Who {
  order_id: number
  quote_id: number
  reason: string
}

export interface FiveWhysRequest extends Who {
  decision_id: number
  problem: string
  why1: string
  why2?: string
  why3?: string
  why4?: string
  why5?: string
  root_cause?: string
}
