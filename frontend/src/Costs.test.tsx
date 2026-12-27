// @vitest-environment jsdom
// made-up values only: a machine-made dumpling costs 0.20 today, one by hand 0.60, a frozen one 0.50
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { Costs } from './Costs'
import { plan } from './fakeShop'
import type { OptimizeResult } from './types'
import { weights } from './words'

afterEach(cleanup)

const row = (name: string) => screen.getByRole('group', { name })
/** a row's pieces as drawn: how long each is, in % of the longest bar */
const drawn = (name: string) => [...row(name).querySelectorAll<HTMLElement>('.bar > div')].map((d) => parseFloat(d.style.width))
const listed = (name: string) => within(row(name)).getAllByRole('button').map((b) => b.textContent)
/** opens a piece, reads it and closes it again */
const tap = (name: string, piece: RegExp) => {
  const button = within(row(name)).getByRole('button', { name: piece })
  fireEvent.click(button)
  const says = screen.getByRole('note').textContent
  fireEvent.click(button)
  return says
}
const show = (other: Partial<OptimizeResult> = {}, grams = { ours: 30, theirs: 15 }) => render(<Costs plan={{ ...plan({}), ...other }} grams={grams} source={(key) => `[${key}]`} />)

it('draws a bar for each way on one scale, with its total, and ticks the best one', () => {
  show()
  expect(screen.getAllByRole('group').map((g) => [g.querySelector('.name')!.textContent, g.querySelector('.total')!.textContent])).toEqual(
    [['Frozen', '$0.50'], ['Hand', '$0.60'], ['✓ Machine', '$0.20']])
  const long = (name: string) => drawn(name).reduce((sum, width) => sum + width, 0)
  expect([long('Frozen'), long('Hand'), long('Machine')]).toEqual([expect.closeTo((0.5 / 0.6) * 100), expect.closeTo(100), expect.closeTo((0.2 / 0.6) * 100)])
  screen.getByText("Machine wins at $0.20: no supplier's $0.39, and folding costs $0.06, not $0.46 by hand.")
})

it('says every piece in dollars, under the bar and in it', () => {
  show()
  expect(listed('Frozen')).toEqual(['Ingredients $0.10', 'Supplier $0.39', 'Delivery gas $0.01'])
  expect(listed('Hand')).toEqual(['Ingredients $0.08', 'Labor $0.46', 'Kitchen costs $0.05', 'Delivery gas $0.01'])
  expect(listed('Machine')).toEqual(['Ingredients $0.08', 'Labor $0.04', 'Machine $0.02', 'Kitchen costs $0.05', 'Delivery gas $0.01'])
  expect([...row('Machine').querySelectorAll('.bar > div')].map((d) => d.textContent)).toEqual(['$0.08', '$0.04', '$0.02', '$0.05', '$0.01'])
})

it('tells on a tap what a piece is made of, its share, and where it comes from', () => {
  show()
  expect(tap('Machine', /^Ingredients/)).toBe('40% of the cost: pork $0.03, flour $0.02, cabbage $0.01, seasoning $0.02.\n' +
    '[pork_g]\n[wrapper_g]\n[cabbage_g]\n[other_filling_g]\nAlso counted: cabbage price, seasoning price, food wasted, bad dumplings by machine, the latest store prices.')
  expect(tap('Frozen', /^Ingredients/)).toMatch(/^20% of the cost\. The food inside, by your recipe\.\n/)
  expect(tap('Frozen', /^Supplier/)).toMatch(/Their labor, freezer and profit: .*at equal weight\.\n\[buy_case_price\]\n\[buy_dumpling_g\]\nAlso counted: .*, water in the dough, .*, flour each, /)
  expect(tap('Hand', /^Labor/)).toMatch(/: folding \$0\.45, prep \$0\.01\. A folder is paid a whole shift, busy or not\.\n\[min_shift_hours\]\n\[prep_cleanup_minutes_per_day\]\n\[wage_hr\]\nAlso counted: mixing dough, mixing filling, mix size, longest shift, folding speed, people folding, dumplings a day, bad dumplings by hand\.$/)
  expect(tap('Machine', /^Labor/)).not.toContain('whole shift')
  expect(tap('Machine', /^Labor/)).toMatch(/: folding, setup and cleaning \$0\.03, prep \$0\.01\./)
})

it('counts running the steamers after the first on every way, frozen too, and not by weight', () => {
  const p = plan({})
  show()
  expect(tap('Machine', /^Kitchen costs/)).toBe('25% of the cost.\n[rent_energy_per_day]\nAlso counted: dumplings a day, bad dumplings by machine.')
  cleanup()
  const steamed = <T extends object | null>(parts: T, usd: number) => parts && { ...parts, rent_energy: usd }
  const breakdown = { ...p.breakdown, buy: steamed(p.breakdown.buy, 0.04), machine: steamed(p.breakdown.machine, 0.09) } as OptimizeResult['breakdown']
  show({ breakdown, breakdown_today: breakdown })
  expect(listed('Frozen')).toEqual(['Ingredients $0.10', 'Kitchen costs $0.04', 'Supplier $0.39', 'Delivery gas $0.01'])
  expect(tap('Frozen', /^Kitchen costs/)).toBe('7% of the cost. Only the extra steamers\' power: frozen dumplings get steamed too.\n[steamer_energy_per_day]\nAlso counted: steamers, dumplings a day.')
  expect(tap('Machine', /^Kitchen costs/)).toBe('38% of the cost.\n[rent_energy_per_day]\n[steamer_energy_per_day]\nAlso counted: steamers, dumplings a day, bad dumplings by machine.')
  expect(screen.getByRole('button', { name: /^yours is/ }).title).toContain('One frozen dumpling alone costs $0.30.') // 0.49 / 2 + 0.05 of delivery and steaming
})

it('says a piece under a cent is one, in the bar, under it and in its share', () => {
  const p = plan({})
  show({ breakdown: { ...p.breakdown, buy: { ...p.breakdown.buy!, delivery: 0.002 } } })
  expect(listed('Frozen')[2]).toBe('Delivery gas under $0.01')
  expect([...row('Frozen').querySelectorAll('.bar > div')].at(-1)!.textContent).toBe('under $0.01')
  expect(tap('Frozen', /^Delivery/)).toMatch(/^Under 1% of the cost\./)
})

it('says the weights it compares, and what one frozen dumpling alone costs', () => {
  show({}, { ours: 30.04, theirs: 15 })
  expect(document.body.textContent).toContain('We compare equal weight: yours is 30.0 g, a frozen one 15.0 g.')
  expect(screen.getByRole('button', { name: /^yours is/ }).title).toContain('One frozen dumpling alone costs $0.25.') // 0.49 / 2 + 0.01 of delivery
  cleanup()
  show({}, { ours: 15.04, theirs: 15 })
  expect(document.body.textContent).not.toContain('equal weight')
})

it('weighs one of your dumplings from the recipe, the water in its dough too', () => {
  const list = Object.fromEntries(Object.entries({ pork_g: 5, cabbage_g: 4, wrapper_g: 10, dough_water_share: 0.5, other_filling_g: 1, buy_dumpling_g: 12 })
    .map(([k, value]) => [k, { value, unit: '', kind: 'assumed' as const, source: '', note: '' }]))
  expect(weights({}, list)).toEqual({ ours: 25, theirs: 12 })
  expect([{ wrapper_g: 12 }, { cabbage_g: 6 }, { pork_g: 7 }].map((config) => weights(config, list)!.ours)).toEqual([28, 27, 27]) // 2 g more flour takes 1 g of water
  expect([weights({}, { ...list, dough_water_share: { ...list.pork_g, value: null } }), weights({}, {})]).toEqual([null, null])
})

it('leaves frozen out when its cost is blank', () => {
  const p = plan({})
  show({ runner_up: 'hand', costs: { ...p.costs, buy: null }, breakdown: { ...p.breakdown, buy: null } })
  expect(screen.getAllByRole('group').map((g) => g.getAttribute('aria-label'))).toEqual(['Hand', 'Machine'])
  screen.getByText('Machine wins at $0.20: folding costs $0.06, not $0.46 by hand.')
})

it('shows hand and machine mixed only when it has a cost, with where both kinds of labor come from', () => {
  const p = plan({})
  show({ costs: { ...p.costs, mixed: null }, breakdown: { ...p.breakdown, mixed: null } })
  expect(screen.queryByRole('group', { name: 'Mixed' })).toBeNull()
  cleanup()
  const mixed = { ...p.breakdown.machine, folding: 0.2 }
  show({ costs: { ...p.costs, mixed: 0.37 }, breakdown: { ...p.breakdown, mixed }, breakdown_today: { ...p.breakdown_today, mixed } })
  expect(row('Mixed').querySelector('.total')!.textContent).toBe('$0.37')
  expect(tap('Mixed', /^Labor/)).toMatch(/ The machine's operator is paid too\.\n\[hand_share\]\n\[min_shift_hours\]\n\[prep_cleanup_minutes_per_day\]\n\[wage_hr\]\n\[machine_setup_clean_hours_per_day\]\n/)
})

it('draws nothing for a supplier under zero, and still says what it is', () => {
  show({ breakdown: { ...plan({}).breakdown, buy: { food: 0.3, supplier: -0.1, delivery: 0.01 } } })
  expect(drawn('Frozen')).toEqual([50, expect.closeTo((0.01 / 0.6) * 100)])
  expect(listed('Frozen')[1]).toBe('Supplier −$0.10')
})

describe('price changes', () => {
  const moved = (name: string) => within(row(name)).queryAllByRole('button', { name: /, moved$/ }).map((b) => b.textContent)
  const striped = (name: string) => [...row(name).querySelectorAll('.bar > div')].map((d) => d.classList.contains('moved'))
  const key = () => screen.queryByText('Striped: moved by the price change.')

  it('stripes only the pieces they moved, and says what those were before', () => {
    show(plan({ shocks: { pork: 50, fuel: 50 } }))
    expect(moved('Machine')).toEqual(['Ingredients $0.12', 'Delivery gas $0.02'])
    expect(striped('Machine')).toEqual([true, false, false, false, true])
    expect([...moved('Hand'), ...moved('Frozen')]).toEqual([]) // these don't move in the made-up shop
    expect(tap('Machine', /^Ingredients/)).toContain(' It was $0.08 before the price change.\n')
    expect(within(row('Machine')).getByRole('button', { name: 'Ingredients $0.12, moved' }).querySelector('.swatch')!.className).toBe('swatch piece ingredients moved') // as in the bar
    expect(key()).not.toBeNull()
  })

  it('says so when a piece moved too little to see in the amount', () => {
    const p = plan({})
    show({ breakdown: { ...p.breakdown, hand: { ...p.breakdown.hand, folding: p.breakdown.hand.folding - 0.00046 } } })
    expect(moved('Hand')).toEqual(['Labor $0.46'])
    expect(tap('Hand', /^Labor/)).toContain(' The price change moved it under a cent.\n')
  })

  it('stripes nothing without one, a hair of rounding aside', () => {
    const p = plan({})
    show({ breakdown: { ...p.breakdown, hand: { ...p.breakdown.hand, folding: p.breakdown.hand.folding + 1e-16 } } })
    expect(['Frozen', 'Hand', 'Machine'].flatMap(moved)).toEqual([])
    expect([document.querySelector('.moved'), key()]).toEqual([null, null])
  })
})
