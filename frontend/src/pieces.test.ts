// made-up values only
import { describe, expect, it } from 'vitest'
import { PIECES, whyBest, worth } from './pieces'
import type { Method, OptimizeResult } from './types'

const make = { pork: 0.05, flour: 0.02, cabbage: 0.01, seasoning: 0.02, rent_energy: 0.1, delivery: 0.004 }
const WAY = {
  buy: { food: 0.09, supplier: 0.3, delivery: 0.002 },
  hand: { ...make, folding: 0.25, prep: 0.05 },
  machine: { ...make, folding: 0.03, prep: 0.05, machine: 0.02 },
  mixed: { ...make, folding: 0.12, prep: 0.05, machine: 0.02 },
}
type Parts = Record<string, number>
const total = (parts: Parts) => Object.values(parts).reduce((a, b) => a + b, 0)
/** best and runner-up as the server ranks them, cheapest first */
const why = (ways: Partial<Record<Method, Parts | null>>) => {
  const [best, runner_up] = (Object.keys(ways) as Method[]).filter((m) => ways[m]).sort((a, b) => total(ways[a]!) - total(ways[b]!))
  const costs = Object.fromEntries(Object.entries(ways).map(([m, parts]) => [m, parts && total(parts)]))
  return whyBest({ best, runner_up, costs, breakdown: ways } as unknown as OptimizeResult)
}

it('cuts each cost into pieces that add up to it', () => {
  for (const parts of Object.values(WAY)) expect(PIECES.reduce((sum, p) => sum + worth(parts, p.parts), 0)).toBeCloseTo(total(parts), 12)
})

describe('why the best way is the cheapest', () => {
  const { buy, hand, machine, mixed } = WAY
  it.each<[string, Partial<Record<Method, Parts | null>>, string]>([
    ['machine, hand', { buy: null, hand, machine }, 'Machine is cheapest because labor is $0.080 a dumpling, against $0.300 by hand, the next cheapest.'],
    ['machine, frozen', { buy, machine }, "Machine is cheapest because you don't pay a supplier to make it, against $0.300 a dumpling for frozen, the next cheapest."],
    ['machine, mixed', { machine, mixed }, 'Machine is cheapest because labor is $0.080 a dumpling, against $0.170 with hand and machine mixed, the next cheapest.'],
    ['frozen, hand', { buy, hand }, 'Frozen is cheapest because you pay no labor of your own, against $0.300 a dumpling by hand, the next cheapest.'],
    ['frozen, machine', { buy, machine: { ...machine, rent_energy: 0.4 } }, 'Frozen is cheapest because you pay no rent, energy or water to make it, against $0.400 a dumpling by machine, the next cheapest.'],
    ['frozen, mixed', { buy, mixed: { ...mixed, rent_energy: 0.4 } }, 'Frozen is cheapest because you pay no rent, energy or water to make it, against $0.400 a dumpling with hand and machine mixed, the next cheapest.'],
    ['hand, machine', { hand, machine: { ...machine, machine: 0.5 } }, 'Hand is cheapest because you pay for no machine, against $0.500 a dumpling by machine, the next cheapest.'],
    ['hand, frozen', { hand, buy: { ...buy, supplier: 0.7 } }, "Hand is cheapest because you don't pay a supplier to make it, against $0.700 a dumpling for frozen, the next cheapest."],
    ['mixed, hand', { hand, mixed }, 'Mixed is cheapest because labor is $0.170 a dumpling, against $0.300 by hand, the next cheapest.'],
    ['a supplier under zero', { buy: { food: 0.1, supplier: -0.1, delivery: 0.002 }, hand: { ...make, folding: 0.01, prep: 0, rent_energy: 0.01 } },
      "Frozen is cheapest because the supplier's part is −$0.100 a dumpling, against none by hand, the next cheapest."],
    ['pieces far apart, totals that read the same', { hand, machine: { ...machine, machine: 0.2202 } },
      'Hand is cheapest by less than a cent because you pay for no machine, against $0.220 a dumpling by machine, the next cheapest.'],
    ['pieces that all read the same', { hand, machine: { ...hand, folding: 0.2502, machine: 0 } }, 'Hand is cheapest by less than a cent.'],
    ['a tie, a hair of rounding aside', { hand, buy: { food: 0.1, supplier: 0.4, delivery: 0.004 + 1e-15 } }, 'Hand and frozen cost the same.'],
  ])('%s', (_, ways, says) => expect(why(ways)).toBe(says))
})
