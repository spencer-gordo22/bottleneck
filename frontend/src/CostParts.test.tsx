// @vitest-environment jsdom
// made-up values only: a machine-made dumpling costs 0.20 today, one by hand 0.60, a frozen one 0.50
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { ASSUMPTIONS, plan } from './fakeShop'
import { Headline } from './Headline'
import type { Assumptions, Competitors, OptimizeResult } from './types'

afterEach(cleanup)

const toggle = () => screen.getByRole('button', { name: "What's in the cost" })
const row = (name: string) => screen.getByRole('group', { name })
/** a row's parts as drawn: their widths in % */
const drawn = (name: string) => [...row(name).querySelectorAll<HTMLElement>('.bar > div')].map((d) => parseFloat(d.style.width))

function show(other: Partial<OptimizeResult> = {}) {
  const competitors: Competitors = { ok: true, competitors: [], median_per_piece: null, menu_price: 1, rank: 1, of: 1 }
  render(<Headline plan={{ data: { ...plan({}), ...other }, error: null, loading: false }} typed={{}} onType={() => {}}
    assumptions={ASSUMPTIONS as unknown as Assumptions} config={{}} competitors={competitors} />)
  fireEvent.click(toggle())
}

it('is closed until you open it, and stays as you left it when the summary closes', () => {
  show()
  fireEvent.click(toggle())
  expect(toggle().getAttribute('aria-expanded')).toBe('false')
  expect(screen.queryAllByRole('group')).toEqual([])

  fireEvent.click(toggle())
  expect(toggle().getAttribute('aria-expanded')).toBe('true')
  expect(document.getElementById(toggle().getAttribute('aria-controls')!)!.contains(row('Machine'))).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Hide summary' }))
  fireEvent.click(screen.getByRole('button', { name: 'Show summary' }))
  row('Machine')
})

it('draws a row for each way, in parts that add up to its cost on one scale', () => {
  show()
  expect(screen.getAllByRole('group').map((g) => g.querySelector('.name')!.textContent)).toEqual(['Frozen', 'Hand', '✓ Machine'])
  const long = (name: string) => drawn(name).reduce((sum, width) => sum + width, 0)
  expect(long('Frozen')).toBeCloseTo((0.5 / 0.6) * 100)
  expect(long('Hand')).toBeCloseTo(100)
  expect(long('Machine')).toBeCloseTo((0.2 / 0.6) * 100)
})

it('names every part, and tells its amount, its share and where it comes from on a tap', () => {
  show()
  const names = (name: string) => within(row(name)).getAllByRole('button').map((b) => b.textContent)
  expect(names('Frozen')).toEqual(['Food inside', "Supplier's labor, freezer, margin", 'Delivery gas'])
  expect(names('Hand')).toEqual(['Pork', 'Flour', 'Cabbage', 'Seasoning', 'Labor', 'Rent, energy, water', 'Delivery gas'])
  expect(names('Machine')).toEqual(['Pork', 'Flour', 'Cabbage', 'Seasoning', 'Labor', 'Rent, energy, water', 'Machine', 'Delivery gas'])
  fireEvent.click(within(row('Machine')).getByRole('button', { name: 'Pork' }))
  expect(screen.getByRole('note').textContent).toBe('$0.030 a dumpling, 15% of the machine cost.\n' +
    'Worked out from: pork in each dumpling, share of ingredients thrown out, and the latest store prices.\n' +
    'pork in each dumpling: 4 g per dumpling. Your choice: made up')
})

it('leaves frozen out when its cost is blank', () => {
  const p = plan({})
  show({ costs: { ...p.costs, buy: null }, breakdown: { ...p.breakdown, buy: null } })
  expect(screen.getAllByRole('group')).toHaveLength(2)
})

it('draws nothing for a supplier part under zero, and still says what it is', () => {
  show({ breakdown: { ...plan({}).breakdown, buy: { food: 0.3, supplier: -0.1, delivery: 0.01 } } })
  expect(drawn('Frozen')).toEqual([50, 0, expect.closeTo((0.01 / 0.6) * 100)])
  fireEvent.click(within(row('Frozen')).getByRole('button', { name: /^Supplier/ }))
  expect(screen.getByRole('note').textContent).toMatch(/^−\$0\.100 a dumpling/)
})
