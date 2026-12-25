// The numbers you can change at the top of the page, as typed, and what they ask the optimizer.
import { NO_SHOCKS, type ShockPercents } from './shocks'
import type { ActionInputs, Method, OptimizeRequest, Summary } from './types'

/** as typed. not there yet or cleared = the shop's own number */
export type Typed = { qty?: string; price?: string; /** in % */ margin?: string }

const number = (s: string | undefined) => (s === undefined || s.trim() === '' ? undefined : Number(s))

export function planRequest({ qty, price, margin }: Typed, { gas, ...food }: ShockPercents = NO_SHOCKS): OptimizeRequest {
  const m = number(margin)
  // whole dumplings, like the sections further down. one that can't be used goes as typed: the server says what's wrong
  return { qty_per_day: typedVolume(qty) ?? number(qty), menu_price: number(price), target_margin: m === undefined ? undefined : m / 100, shocks: { ...food, fuel: gas } }
}

/** a box on its own, for the sections further down; null when it's empty or can't be used, so the shop's number goes in */
export function typedNumber(s: string | undefined): number | null {
  const n = number(s)
  return n !== undefined && n > 0 ? n : null
}

/** the charts need whole dumplings, at least one */
export function typedVolume(s: string | undefined): number | null {
  const n = typedNumber(s)
  return n === null ? null : Math.max(1, Math.round(n))
}

export type Step =
  | { action: 'buy_machine'; inputs: ActionInputs['buy_machine'] }
  | { action: 'switch_mode'; inputs: ActionInputs['switch_mode'] }

/** the actions that take the shop to a plan, in order: none when it's there already, null when no action gets there */
export function stepsTo(plan: Method, { mode, labor_mode }: Pick<Summary, 'mode' | 'labor_mode'>): Step[] | null {
  if (plan === 'mixed') return null // no action splits the folding
  if (plan === 'hand' && labor_mode === 'machine') return null // a machine can't be sold
  const to = plan === 'buy' ? 'buy' : 'make'
  const steps: Step[] = []
  if (plan === 'machine' && labor_mode === 'hand') steps.push({ action: 'buy_machine', inputs: {} })
  if (mode !== to) steps.push({ action: 'switch_mode', inputs: { to } })
  return steps
}
