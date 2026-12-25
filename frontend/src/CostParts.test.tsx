// @vitest-environment jsdom
// made-up values only: a machine-made dumpling costs 0.20 today, one by hand 0.60, a frozen one 0.50
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { ASSUMPTIONS, plan } from './fakeShop'
import { Headline } from './Headline'
import type { Assumptions, Competitors, OptimizeResult } from './types'
import { sourceOf } from './words'

afterEach(cleanup)

const toggle = () => screen.getByRole('button', { name: "What's in the cost" })
const row = (name: string) => screen.getByRole('group', { name })
/** a row's parts as drawn: [width in %, hatched or not] */
const drawn = (name: string) => [...row(name).querySelectorAll<HTMLElement>('.bar > div')].map((d) => [parseFloat(d.style.width), d.classList.contains('moved')] as const)
const moved = (name: string) => within(row(name)).queryAllByRole('button', { name: /, moved$/ }).map((b) => b.textContent)
const line = () => screen.queryByText(/of the machine cost moved/)?.textContent

function show(shocks: Partial<OptimizeResult['shocks']> = {}, other: Partial<OptimizeResult> = {}) {
  const competitors: Competitors = { ok: true, competitors: [], median_per_piece: null, menu_price: 1, rank: 1, of: 1 }
  render(<Headline plan={{ data: { ...plan({ shocks }), ...other }, error: null, loading: false }} typed={{}} onType={() => {}}
    assumptions={ASSUMPTIONS as unknown as Assumptions} config={{}} competitors={competitors} from={(k) => sourceOf(k, (ASSUMPTIONS as unknown as Assumptions)[k])} />)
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
  fireEvent.click(screen.getByRole('button', { name: 'Summary' }))
  fireEvent.click(screen.getByRole('button', { name: 'Summary' }))
  row('Machine')
})

it('draws a row for each way, in parts that add up to its cost on one scale', () => {
  show()
  expect(screen.getAllByRole('group').map((g) => g.querySelector('.name')!.textContent)).toEqual(['Frozen', 'Hand', '✓ Machine'])
  const long = (name: string) => drawn(name).reduce((sum, [width]) => sum + width, 0)
  expect(long('Frozen')).toBeCloseTo((0.5 / 0.6) * 100)
  expect(long('Hand')).toBeCloseTo(100)
  expect(long('Machine')).toBeCloseTo((0.2 / 0.6) * 100)
})

it('names every part, and tells its amount, its share and where it comes from on a tap', () => {
  show()
  const names = (name: string) => within(row(name)).getAllByRole('button').map((b) => b.textContent)
  expect(names('Frozen')).toEqual(['Food inside', "Supplier's labor, freezer, margin", 'Delivery gas'])
  expect(names('Hand')).toEqual(['Pork', 'Flour', 'Cabbage', 'Seasoning', 'Folding labor', 'Prep labor', 'Rent, energy, water', 'Delivery gas'])
  expect(names('Machine')).toEqual(['Pork', 'Flour', 'Cabbage', 'Seasoning', 'Folding labor', 'Prep labor', 'Rent, energy, water', 'Machine', 'Delivery gas'])
  fireEvent.click(within(row('Machine')).getByRole('button', { name: 'Pork' }))
  expect(screen.getByRole('note').textContent).toBe('$0.030 a dumpling, 15% of the machine cost.\n' +
    'Worked out from: pork in each dumpling, share of ingredients thrown out, and the latest store prices.\n' +
    'pork in each dumpling: 4 g per dumpling. Your choice: made up')
})

it('says by hand that folding and prep share one paid shift', () => {
  show()
  const tip = (way: string, part: string) => within(row(way)).getByRole('button', { name: part }).title
  expect(tip('Hand', 'Folding labor')).toContain("of the hand cost. Includes the rest of the paid shift when there's less to fold.\n")
  expect(tip('Hand', 'Prep labor')).toMatch(/less prep saves nothing\.\nWorked out from: time to make dough and filling and clean up, /)
  expect(tip('Machine', 'Prep labor')).toMatch(/of the machine cost\.\nWorked out from: time to make dough and filling and clean up, /)
})

it('says the food inside is your recipe at your prices, whatever a frozen one weighs', () => {
  show()
  fireEvent.click(within(row('Frozen')).getByRole('button', { name: 'Food inside' }))
  expect(screen.getByRole('note').textContent).toMatch(/Worked out from: pork in each dumpling, /)
  expect(screen.getByRole('note').textContent).not.toContain('frozen dumpling')
})

it('takes apart making with both like the machine, with the folders and the operator in the folding', () => {
  const p = plan({})
  const mixed = { ...p.breakdown.machine, folding: 0.2 }
  show({}, { costs: { ...p.costs, mixed: 0.37 }, breakdown: { ...p.breakdown, mixed }, breakdown_today: { ...p.breakdown_today, mixed } })
  const names = (name: string) => within(row(name)).getAllByRole('button').map((b) => b.textContent)
  expect(names('Mixed')).toEqual(names('Machine'))
  const tip = (part: string) => within(row('Mixed')).getByRole('button', { name: part }).title
  expect(tip('Folding labor')).toMatch(/^\$0\.200 a dumpling.* of the mixed cost\. Includes the rest of the paid shift.*\nWorked out from: share folded by hand .*shortest shift a folder.*machine operator is paid for/)
  expect(tip('Prep labor')).toContain("inside the folder's paid shift")
})

it('leaves frozen out when its cost is blank', () => {
  const p = plan({})
  show({}, { costs: { ...p.costs, buy: null }, breakdown: { ...p.breakdown, buy: null }, breakdown_today: { ...p.breakdown_today, buy: null } })
  expect(screen.getAllByRole('group')).toHaveLength(2)
})

it('draws nothing for a supplier part under zero, and still says what it is', () => {
  show({}, { breakdown: { ...plan({}).breakdown, buy: { food: 0.3, supplier: -0.1, delivery: 0.01 } } })
  expect(drawn('Frozen').map(([width]) => width)).toEqual([50, 0, expect.closeTo((0.01 / 0.6) * 100)])
  fireEvent.click(within(row('Frozen')).getByRole('button', { name: /^Supplier/ }))
  expect(screen.getByRole('note').textContent).toMatch(/^−\$0\.100 a dumpling/)
})

describe('price shocks', () => {
  it('hatches only the parts they moved, and says what those were before', () => {
    show({ pork: 50, fuel: 50 })
    expect(moved('Machine')).toEqual(['Pork', 'Delivery gas'])
    expect(drawn('Machine').map(([, hatched]) => hatched)).toEqual([true, false, false, false, false, false, false, false, true])
    expect([...moved('Hand'), ...moved('Frozen')]).toEqual([]) // these don't move in the made-up shop
    fireEvent.click(within(row('Machine')).getByRole('button', { name: 'Pork, moved' }))
    expect(screen.getByRole('note').textContent).toMatch(/^\$0\.070 a dumpling, 28% of the machine cost\. It was \$0\.030 before the price shocks \(\+133\.3%\)\.\n/)
    const swatch = (part: string) => within(row('Machine')).getByRole('button', { name: part }).querySelector('.swatch')!.className
    expect([swatch('Pork, moved'), swatch('Folding labor')]).toEqual(['swatch part pork moved', 'swatch part folding']) // as in the bar
  })

  it('says how much a part moved, even when that is too small to see in the amount', () => {
    const p = plan({})
    show({}, { breakdown: { ...p.breakdown, hand: { ...p.breakdown.hand, folding: p.breakdown.hand.folding * 0.999 } } })
    fireEvent.click(within(row('Hand')).getByRole('button', { name: 'Folding labor, moved' }))
    expect(screen.getByRole('note').textContent).toContain('before the price shocks (−0.1%).')
  })

  it('takes a hair of rounding for no move', () => {
    const p = plan({})
    show({}, { breakdown: { ...p.breakdown, hand: { ...p.breakdown.hand, folding: p.breakdown.hand.folding + 1e-16 } } })
    expect(moved('Hand')).toEqual([])
  })

  it('says how much of the machine cost moved and what that did to the total', () => {
    show({ pork: 50 }) // 0.03 of 0.20 moved, and it is 0.04 more
    expect(line()).toBe('15% of the machine cost moved, so the total moved 20%.')
    cleanup()
    show({ pork: -10, cabbage: -5 }) // 0.04 of 0.20 moved, and it is 0.010 less
    expect(line()).toBe('20% of the machine cost moved, so the total moved −5%.')
    cleanup()
    show({ flour: 5, seasoning: 5, cabbage: 5, rent_energy: 1 }) // 0.10 of 0.20, and 0.0112 more
    expect(line()).toBe('50% of the machine cost moved, so the total moved 5.6%.')
  })

  it('hatches nothing and says nothing without one', () => {
    show()
    expect(['Frozen', 'Hand', 'Machine'].flatMap(moved)).toEqual([])
    expect(document.querySelector('.moved')).toBeNull()
    expect(line()).toBeUndefined()
  })
})
