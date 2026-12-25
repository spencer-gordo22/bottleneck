// The pieces a cost is cut into on the page, and which of them makes the best way the cheapest.
import { money, money3 } from './format'
import type { Method, OptimizeResult } from './types'
import { WAYS } from './words'

/** parts = its parts in the answer's breakdown. is, none = how the sentence says it costs something, or nothing at all */
export const PIECES = [
  { key: 'ingredients', name: 'Ingredients', parts: ['pork', 'flour', 'cabbage', 'seasoning', 'food'], is: 'ingredients are', none: 'you pay for no ingredients' },
  { key: 'labor', name: 'Labor', parts: ['folding', 'prep'], is: 'labor is', none: 'you pay no labor of your own' },
  { key: 'machine', name: 'Machine', parts: ['machine'], is: 'the machine is', none: 'you pay for no machine' },
  { key: 'rent', name: 'Rent, energy, water', parts: ['rent_energy'], is: 'rent, energy and water are', none: 'you pay no rent, energy or water to make it' },
  { key: 'supplier', name: 'Supplier', parts: ['supplier'], is: "the supplier's labor, freezer and margin are", none: "you don't pay a supplier's labor, freezer and margin" },
  { key: 'delivery', name: 'Delivery gas', parts: ['delivery'], is: 'delivery gas is', none: 'you pay no delivery gas' },
] as const

/** what a piece costs a dumpling; 0 for a way that has none of it */
export const worth = (breakdown: Record<string, number>, parts: readonly string[]) => parts.reduce((sum, k) => sum + (breakdown[k] ?? 0), 0)

const BY: Record<Method, string> = { buy: 'for frozen', hand: 'by hand', machine: 'by machine', mixed: 'with hand and machine mixed' }

/** one sentence: the piece where the best way saves the most over the runner-up, in the amounts the bars show */
export function whyBest({ best, runner_up, costs, breakdown }: Pick<OptimizeResult, 'best' | 'runner_up' | 'costs' | 'breakdown'>): string {
  const [name, other] = [best, runner_up].map((m) => WAYS.find(([way]) => way === m)![1])
  const [cost, next] = [costs[best] ?? NaN, costs[runner_up] ?? NaN]
  if (Math.abs(next - cost) < 1e-9) return `${name} and ${other.toLowerCase()} cost the same.`
  const [ours, theirs] = [breakdown[best], breakdown[runner_up]].map((parts) => (parts ?? {}) as Record<string, number>)
  const [top] = PIECES.map((p) => ({ ...p, a: worth(ours, p.parts), b: worth(theirs, p.parts) })).sort((x, y) => y.b - y.a - (x.b - x.a))
  const close = money(cost) === money(next) ? ' by less than a cent' : '' // the totals beside the bars read the same
  if (money3(top.a) === money3(top.b)) return `${name} is cheapest by less than a cent.` // no piece to point at
  const against = top.b === 0 ? 'none' : money3(top.b)
  return `${name} is cheapest${close} because ${top.a === 0 ? `${top.none}, against ${against} a dumpling` : `${top.is} ${money3(top.a)} a dumpling, against ${against}`} ${BY[runner_up]}.`
}
