// Price changes as the sliders hold them (whole percents) and as the api wants them (fractions).
import { pct } from './format'
import type { ShockInput } from './types'

/** percent change per input, e.g. { pork: 20 } = pork +20% */
export type ShockPercents = Record<ShockInput, number>
/** how far a price can be moved */
export const SLIDER = { type: 'range', min: -30, max: 50, step: 5 } as const
export const NO_SHOCKS: ShockPercents = { pork: 0, flour: 0, cabbage: 0, seasoning: 0, gas: 0, rent_energy: 0 }
export const toFractions = (s: ShockPercents) =>
  Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v / 100])) as Record<ShockInput, number>
export const signed = (n: number) => `${n > 0 ? '+' : ''}${pct(n / 100)}`
