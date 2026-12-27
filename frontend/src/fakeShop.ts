// For tests only: stands in for the server with made-up values, so whole sections can load, be clicked and typed in.
import { configure } from '@testing-library/react'
import { vi } from 'vitest'
import type { OptimizeRequest, OptimizeResult, Range, ShockPct, SimulateRequest, SimulationResult, StationRanges } from './types'

configure({ asyncUtilTimeout: 4000 }) // ms a test waits for the page. the usual 1000 is too short when the computer is busy

const a = (value: number | number[], unit: string) => ({ value, unit, kind: 'assumed', source: 'made up', note: '' })
export const ASSUMPTIONS = {
  qty_per_day: a(100, 'dumplings/day'), menu_price_per_dumpling: a(1, 'USD/dumpling'),
  orders_per_hour: a([2, 3], 'orders/hour, list'), pork_g: a(4, 'g/dumpling'), cabbage_g: a(3, 'g/dumpling'),
  wrapper_g: a(2, 'g/dumpling'), dough_water_share: a(0.5, 'fraction'), other_filling_g: a(1, 'g/dumpling'), passthrough_pct: a(0.5, 'fraction'), passthrough_lag_months: a(1, 'months'),
  min_shift_hours: a(3, 'hours/shift'), max_shift_hours: a(9, 'hours/shift'), wage_hr: a(10, 'USD/hr'),
  prep_cleanup_minutes_per_day: a(10, 'min/day'), dough_mix_minutes: a(4, 'min/batch'), filling_mix_minutes: a(6, 'min/batch'), mix_batch_dumplings: a(400, 'dumplings/batch'),
  folders: a(1, 'count'), steamers: a(1, 'count'), steamer_price: a(800, 'USD'), steamer_energy_per_day: a(4, 'USD/day'),
  min_pork_share: a(0.3, 'share of all filling'),
}

/** what +50% on one price adds to a machine-made dumpling, so each box gives its own answer */
export const ADDS: ShockPct = { pork: 0.04, flour: 0.03, cabbage: 0.02, seasoning: 0.05, fuel: 0.01, rent_energy: 0.06 }

const PARTS = { pork: 0.03, flour: 0.02, cabbage: 0.01, seasoning: 0.02, folding: 0.03, prep: 0.01, rent_energy: 0.05, delivery: 0.01, machine: 0.02 }
const HAND = { pork: 0.03, flour: 0.02, cabbage: 0.01, seasoning: 0.02, folding: 0.45, prep: 0.01, rent_energy: 0.05, delivery: 0.01 }
const FROZEN = { food: 0.1, supplier: 0.39, delivery: 0.01 }

export function plan({ qty_per_day = 100, menu_price = 1, shocks = {} }: OptimizeRequest): OptimizeResult {
  const all = { pork: 0, flour: 0, cabbage: 0, seasoning: 0, fuel: 0, rent_energy: 0, ...shocks }
  const machine = 0.2 + Object.entries(ADDS).reduce((sum, [k, add]) => sum + (add * all[k as keyof ShockPct]) / 50, 0)
  const parts = { ...PARTS }
  for (const k of Object.keys(ADDS) as (keyof ShockPct)[]) parts[k === 'fuel' ? 'delivery' : k] += (ADDS[k] * all[k]) / 50
  const keep = menu_price - machine
  const saves = (0.5 - machine) * qty_per_day
  const left = (keep * qty_per_day - 280) * 25 // a month, after the lease and a worker in cover
  const payback = (total: number) => (left > 0 ? total / left : null)
  return {
    ok: true, qty_per_day, menu_price, shocks: all, costs: { buy: 0.5, hand: 0.6, machine, mixed: null }, staff: { folders: 1, cost: 0.6, most_per_day: 240, needed: 1 }, best: 'machine', best_today: 'machine',
    breakdown: { buy: FROZEN, hand: HAND, machine: parts, mixed: null }, breakdown_today: { buy: FROZEN, hand: HAND, machine: PARTS, mixed: null },
    runner_up: 'buy', gap: { usd: 0.5 - machine, share: (0.5 - machine) / 0.5 }, margin: keep / menu_price, keep_per_dumpling: keep,
    profit_per_day: keep * qty_per_day, profit_per_year: keep * qty_per_day * 300,
    setup: { items: { setup_buildout: 1000, machine_price: 200 }, total: 1200, payback_months: payback(1200),
      lean: { items: { setup_buildout: 400, machine_price: 200 }, total: 600, payback_months: payback(600) },
      machine: { vs: 'buy', saves_per_day: saves, payback_days: 200 / saves } },
    cover: { qty: 350, lease_per_day: 80, worker_per_day: 200 }, flips: { operator_hours: 5.21, machine_rate_per_hr: 31.9, under_qty: { qty: 40, to: 'buy' } },
    operator: { by_minute: 'machine', on_shift: 'buy', shift_hours: 3 }, break_even_qty: { hand: 120, machine: 40 }, headroom_pct: null, full_hit_week: Object.values(all).some((x) => x !== 0) ? 3 : null,
  }
}

/** the same on every day */
export const same = (n: number): Range => ({ avg: n, min: n, max: n })
const station: StationRanges = { utilization: same(0.2), busy: same(0.2), max_queue: same(1), queue_unit: 'orders', avg_wait_minutes: same(0), processed: same(1) }
/** two kitchen days, calm and alike unless you change them */
export const days = ({ mode = 'hand', fold_ahead = true, practice = 'experienced', seed = 0 }: SimulateRequest): SimulationResult => ({
  ok: true, mode, seed, days: 2, practice: mode === 'hand' && !fold_ahead ? practice : null, fold_rate_per_hr: practice === 'new' ? 20 : 30,
  fold_cv: practice === 'new' ? 0.4 : 0.1, service_minutes: 60, fold_ahead, order: ['fold', 'steam', 'serve'],
  folded_stock: fold_ahead ? { at_open: same(1234), hours: same(7.06) } : null,
  stations: { fold: fold_ahead ? null : station, steam: { ...station, utilization: same(0.4) }, serve: station }, bottleneck: 'steam',
  orders_ordered: same(9), orders_served: same(9), orders_unserved: same(0),
})
const run_out = { lbs_on_hand: 1, lbs_per_week: 1, weeks_of_stock: 1, run_out_week: 1 }
const applied = (decision_id: number, type: string, id: string, name: string, key: string, now: string | number) => () => ({
  ok: true, decision_id, status: 'applied', changes: {}, changed: [{ type, id, name, values: [{ key, old: null, new: now }] }], expected: { status: 'not_computed', missing: [] },
})
const prices = (...values: number[]) => () => ({ unit: 'USD/lb', points: values.map((value, i) => ({ date: `2030-0${i + 1}-01`, value })) })
const ANSWERS: Record<string, (body: never) => unknown> = {
  '/api/prices/APU0000FD4101': prices(100, 110, 99, 99), // +10%, -10%, 0%
  '/api/prices/APU0000701111': prices(100, 150),
  '/api/prices/WPU01130211': prices(100, 200, 100),
  '/api/prices/APUS49A74714': prices(), // none saved
  '/api/actions/buy_machine': applied(1, 'station', 'fold', 'Fold', 'labor_mode', 'machine'),
  '/api/actions/switch_mode': applied(2, 'supplier', 'ingredients', 'Ingredient supplier', 'mode', 'make'),
  '/api/actions/change_rule': applied(3, 'rule', 'min_pork_share', 'Pork rule', 'min_pork_share', 0.45),
  '/api/summary': () => ({ ok: true, mode: 'make', labor_mode: 'machine', break_even_qty: 40, hand: { break_even_qty: 120 } }),
  '/api/assumptions': () => ASSUMPTIONS,
  '/api/decisions': () => [],
  '/api/competitors': () => ({ ok: true, competitors: [], median_per_piece: null, menu_price: 1, rank: 1, of: 1 }),
  '/api/objects': () => ({ ok: true, types: [] }),
  '/api/optimize': plan,
  '/api/cost/sweep': ({ quantities }: { quantities: number[] }) => ({ ok: true, notes: [], break_even_qty: [40], machine_payback: { qty: 0, until: null, again: null, missing: [] },
    points: quantities.map((qty) => ({ qty, make_per_dumpling: 20 / qty, buy_per_dumpling: 0.5, cheaper: 'make' })) }),
  '/api/scenario': () => ({ ok: true, notes: [], weeks: [1, 2].map((week) => ({ week, make_per_dumpling: 0.2, buy_per_dumpling: 0.5 })),
    run_out: { pork: run_out, flour: run_out, cabbage: run_out }, buy_price_change_week: 2, break_even_qty: { before: 40, after: 40 } }),
  '/api/simulate': days,
}

/** the session ids the server has a copy for; clear it and the server has restarted */
export const copies = new Set<string | null>()

/** every cheapest plan asked for, alone or many in one request */
export const plansIn = (sent: [string, unknown, string | null][]) =>
  sent.flatMap(([path, body]) => (path === '/api/optimize' ? [body] : path === '/api/optimize/many' ? (body as { plans: unknown[] }).plans : [])) as OptimizeRequest[]

/** answers every route the page asks for, these ones your way; returns what was sent, as [path, body, session id] */
export function fakeShop(yours: typeof ANSWERS = {}): [string, unknown, string | null][] {
  const sent: [string, unknown, string | null][] = []
  const answers = { ...ANSWERS, ...yours }
  answers['/api/optimize/many'] ??= ({ plans }: { plans: never[] }) => ({ ok: true, results: plans.map(answers['/api/optimize']) })
  vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {}
    const headers = new Headers(init?.headers)
    const session = headers.get('X-Session')
    sent.push([path, body, session])
    if (headers.has('X-Session-Known') && !copies.has(session))
      return Response.json({ ok: false, error: 'Your copy was reset when the server restarted.', unknown_session: true }, { status: 404 })
    copies.add(session)
    return Response.json(await answers[path](body as never))
  })
  return sent
}
