// The numbers you can change at the top of the page, as typed, and what they ask the optimizer.
import { NO_SHOCKS, type ShockPercents } from './shocks'
import type { OptimizeRequest } from './types'

/** as typed. not there yet or cleared = the shop's own number */
export type Typed = { qty?: string; price?: string; /** in % */ margin?: string }

const number = (s: string | undefined) => (s === undefined || s.trim() === '' ? undefined : Number(s))

export function planRequest({ qty, price, margin }: Typed, { gas, ...food }: ShockPercents = NO_SHOCKS): OptimizeRequest {
  const m = number(margin)
  return { qty_per_day: number(qty), menu_price: number(price), target_margin: m === undefined ? undefined : m / 100, shocks: { ...food, fuel: gas } }
}

/** the volume for the charts further down: what you typed if it can be drawn, else the shop's */
export function volume(qty: string | undefined, shops: number | null): number | null {
  const q = Math.round(number(qty) ?? 0)
  return q > 0 ? q : shops
}
