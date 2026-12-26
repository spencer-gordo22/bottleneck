// made-up values only
import { describe, expect, it } from 'vitest'
import { cents, PIECES, whyBest, worth } from './pieces'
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

it('says a piece to the cent, and one under a cent as that', () => {
  expect([0.146, 0.004, 0, -0.1].map(cents)).toEqual(['$0.15', 'under $0.01', '$0.00', '−$0.10'])
})

describe('why the best way wins', () => {
  const { buy, hand, machine, mixed } = WAY
  const dear = { ...machine, rent_energy: 0.4 }
  it.each<[string, Partial<Record<Method, Parts | null>>, string]>([
    ['machine', { buy, hand, machine }, "Machine wins at $0.30: no supplier's $0.30, and folding costs $0.10, not $0.30 by hand."],
    ['machine, with no price for frozen', { buy: null, hand, machine }, 'Machine wins at $0.30: folding costs $0.10, not $0.30 by hand.'],
    ['machine, with mixed as the runner-up', { machine, mixed, hand }, 'Machine wins at $0.30: folding costs $0.10, not $0.30 by hand.'],
    ['machine, under a cent of folding', { hand, machine: { ...make, folding: 0.003, machine: 0.001 } }, 'Machine wins at $0.21: folding costs under $0.01, not $0.30 by hand.'],
    ['frozen, both lose on the same piece', { buy: { ...buy, supplier: 0.1 }, hand, machine: { ...machine, machine: 0.07 } }, 'Frozen wins at $0.19: no folding ($0.30 by hand or $0.15 by machine).'],
    ['frozen, each loses on its own', { buy, hand: { ...hand, folding: 0.6 }, machine: dear }, 'Frozen wins at $0.39: no folding ($0.65 by hand), and no kitchen costs ($0.40 by machine).'],
    ['frozen, against dearer food', { buy: { ...buy, supplier: 0.01 }, hand: { ...hand, pork: 0.5 } }, 'Frozen wins at $0.10: ingredients cost $0.09, not $0.55 by hand.'],
    ['frozen, with a second steamer to run', { buy: { ...buy, rent_energy: 0.02 }, machine: dear }, 'Frozen wins at $0.41: kitchen costs are $0.02, not $0.40 by machine.'],
    ['hand', { buy: { ...buy, supplier: 0.7 }, hand, machine: { ...machine, machine: 0.5 } }, "Hand wins at $0.50: no supplier's $0.70, and folding costs $0.30, not $0.58 by machine."],
    ['mixed', { buy: { ...buy, supplier: 0.5 }, hand, machine: { ...machine, machine: 0.2 }, mixed }, "Mixed wins at $0.39: no supplier's $0.50, and folding costs $0.19, not $0.30 by hand or $0.28 by machine."],
    ['a supplier under zero', { buy: { food: 0.1, supplier: -0.1, delivery: 0.002 }, hand: { ...make, folding: 0.05, prep: 0, rent_energy: 0.01 } },
      'Frozen wins at $0.00: no folding ($0.05 by hand).'],
    ['totals that read the same', { hand, machine: { ...machine, machine: 0.2202 } }, 'Hand wins at $0.50, by under a cent.'],
    ['the same, with a piece far apart', { hand, buy: { ...buy, supplier: 0.4122 } }, "Hand wins at $0.50, by under a cent: no supplier's $0.41."],
    ['a tie, a hair of rounding aside', { hand, buy: { food: 0.1, supplier: 0.4, delivery: 0.004 + 1e-15 } }, 'Hand and frozen both cost $0.50.'],
  ])('%s', (_, ways, says) => expect(why(ways)).toBe(says))
})
