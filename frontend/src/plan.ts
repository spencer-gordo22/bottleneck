// The numbers you can change on the page, as typed, and what they ask the optimizer.
import { NO_SHOCKS, type ShockPercents } from './shocks'
import type { ActionInputs, Method, OptimizeRequest, Summary } from './types'

/** as typed, by the setting's name. not there yet or cleared = the shop's own number */
export type Typed = { qty_per_day?: string; menu_price_per_dumpling?: string; folders?: string; open_days_per_year?: string; /** 0 to 1 */ hand_share?: string
  /** 0 to 0.5 */ hand_scrap_pct?: string; machine_scrap_pct?: string
  machine_price?: string; machine_rate_per_hr?: string; /** 0 = paid by the minute */ operator_min_shift_hours?: string; /** the folder's day */ fold_rate_per_hr?: string
  /** 1 to 3, whole: its box keeps it so */ steamers?: string }

/** what's in each box that isn't empty. dumplings and people are whole, and at least one */
const numbers = (typed: Typed): { [k in keyof Typed]?: number } =>
  Object.fromEntries(Object.entries(typed).filter(([, s]) => s?.trim()).map(([k, s]) => {
    const n = Number(s)
    return [k, (k === 'qty_per_day' || k === 'folders') && n > 0 ? Math.max(1, Math.round(n)) : n]
  }))

export function planRequest(typed: Typed, { gas, ...food }: ShockPercents = NO_SHOCKS): OptimizeRequest {
  // one that can't be used goes as typed: the server says what's wrong
  const { qty_per_day, menu_price_per_dumpling: menu_price, ...config } = numbers(typed)
  return { qty_per_day, menu_price, shocks: { ...food, fuel: gas }, config }
}

/** the server's own limits (backend/cost.py) */
export const MOST: { [k in keyof Typed]?: number } = { open_days_per_year: 366, folders: 10_000, steamers: 3 }

/** 0 is a choice here: none by hand, none bad, no minimum shift, a machine for free */
const FROM_0 = ['hand_share', 'hand_scrap_pct', 'machine_scrap_pct', 'operator_min_shift_hours', 'machine_price']

/** the same for the sections further down: one that can't be used is left out, so the shop's number goes in */
export const usable = (typed: Typed): ReturnType<typeof numbers> => Object.fromEntries(Object.entries(numbers(typed)).filter(([k, n]) => (n > 0 && n <= (MOST[k as keyof Typed] ?? Infinity)) || (n === 0 && FROM_0.includes(k))))

export type Step =
  | { action: 'buy_machine'; inputs: ActionInputs['buy_machine'] }
  | { action: 'switch_mode'; inputs: ActionInputs['switch_mode'] }

/** the one action that takes the shop to a plan: 'there' when it's on it already, null when no action gets there */
export function stepTo(plan: Method, { mode, labor_mode }: Pick<Summary, 'mode' | 'labor_mode'>): Step | 'there' | null {
  if (plan === 'mixed') return null // no action splits the folding
  if (plan === 'hand' && labor_mode === 'machine') return null // a machine can't be sold
  const to = plan === 'buy' ? 'buy' : 'make'
  if (plan === 'machine' && labor_mode === 'hand') return { action: 'buy_machine', inputs: mode === to ? {} : { also_make: true } }
  return mode === to ? 'there' : { action: 'switch_mode', inputs: { to } }
}
