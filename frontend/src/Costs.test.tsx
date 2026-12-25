// @vitest-environment jsdom
// made-up values only: a machine-made dumpling costs 0.20 today, one by hand 0.60, a frozen one 0.50
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { Costs } from './Costs'
import { plan } from './fakeShop'
import type { OptimizeResult } from './types'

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
const show = (other: Partial<OptimizeResult> = {}) => render(<Costs plan={{ ...plan({}), ...other }} source={(key) => `[${key}]`} />)

it('draws a bar for each way on one scale, with its total, and ticks the best one', () => {
  show()
  expect(screen.getAllByRole('group').map((g) => [g.querySelector('.name')!.textContent, g.querySelector('.total')!.textContent])).toEqual(
    [['Frozen', '$0.50'], ['Hand', '$0.60'], ['✓ Machine', '$0.20']])
  const long = (name: string) => drawn(name).reduce((sum, width) => sum + width, 0)
  expect([long('Frozen'), long('Hand'), long('Machine')]).toEqual([expect.closeTo((0.5 / 0.6) * 100), expect.closeTo(100), expect.closeTo((0.2 / 0.6) * 100)])
  screen.getByText("Machine is cheapest because you don't pay a supplier to make it, against $0.390 a dumpling for frozen.")
})

it('says every piece in dollars, under the bar and in it', () => {
  show()
  expect(listed('Frozen')).toEqual(['Ingredients $0.100', 'Supplier $0.390', 'Delivery gas $0.010'])
  expect(listed('Hand')).toEqual(['Ingredients $0.080', 'Labor $0.460', 'Rent, energy, water $0.050', 'Delivery gas $0.010'])
  expect(listed('Machine')).toEqual(['Ingredients $0.080', 'Labor $0.040', 'Machine $0.020', 'Rent, energy, water $0.050', 'Delivery gas $0.010'])
  expect([...row('Machine').querySelectorAll('.bar > div')].map((d) => d.textContent)).toEqual(['$0.080', '$0.040', '$0.020', '$0.050', '$0.010'])
})

it('tells on a tap what a piece is made of, its share, and where it comes from', () => {
  show()
  expect(tap('Machine', /^Ingredients/)).toBe('$0.080 a dumpling, 40% of the machine cost: pork $0.030, flour $0.020, cabbage $0.010, seasoning $0.020.\n' +
    'Worked out from: pork in each dumpling, flour in each wrapper, cabbage in each dumpling, seasoning: soy, sesame oil, wine, hoisin, ginger, scallion, ' +
    'cabbage price, price of the other filling, share of ingredients thrown out, and the latest store prices.\n[pork_g]\n[wrapper_g]\n[cabbage_g]\n[other_filling_g]')
  expect(tap('Frozen', /^Ingredients/)).toMatch(/^\$0\.100 a dumpling, 20% of the frozen cost\. The food inside, by your own recipe\.\n/)
  expect(tap('Frozen', /^Supplier/)).toMatch(/Their labor, freezer and margin: .*\n\[buy_case_price\]$/s)
  expect(tap('Hand', /^Labor/)).toMatch(/: folding \$0\.450, prep \$0\.010\. A folder is paid for a whole shift, .*\n\[min_shift_hours\]\n\[prep_hours_per_day\]\n\[wage_hr\]$/s)
  expect(tap('Machine', /^Labor/)).not.toContain('whole shift')
})

it('leaves frozen out when its cost is blank', () => {
  const p = plan({})
  show({ runner_up: 'hand', costs: { ...p.costs, buy: null }, breakdown: { ...p.breakdown, buy: null } })
  expect(screen.getAllByRole('group').map((g) => g.getAttribute('aria-label'))).toEqual(['Hand', 'Machine'])
  screen.getByText('Machine is cheapest because labor is $0.040 a dumpling, against $0.460 by hand.')
})

it('shows hand and machine mixed only when it has a cost, with where both kinds of labor come from', () => {
  const p = plan({})
  show({ costs: { ...p.costs, mixed: null }, breakdown: { ...p.breakdown, mixed: null } })
  expect(screen.queryByRole('group', { name: 'Mixed' })).toBeNull()
  cleanup()
  const mixed = { ...p.breakdown.machine, folding: 0.2 }
  show({ costs: { ...p.costs, mixed: 0.37 }, breakdown: { ...p.breakdown, mixed } })
  expect(row('Mixed').querySelector('.total')!.textContent).toBe('$0.37')
  expect(tap('Mixed', /^Labor/)).toMatch(/\n\[hand_share\]\n\[min_shift_hours\]\n\[prep_hours_per_day\]\n\[wage_hr\]\n\[machine_setup_clean_hours_per_day\]$/)
})

it('draws nothing for a supplier under zero, and still says what it is', () => {
  show({ breakdown: { ...plan({}).breakdown, buy: { food: 0.3, supplier: -0.1, delivery: 0.01 } } })
  expect(drawn('Frozen')).toEqual([50, expect.closeTo((0.01 / 0.6) * 100)])
  expect(listed('Frozen')[1]).toBe('Supplier −$0.100')
})
