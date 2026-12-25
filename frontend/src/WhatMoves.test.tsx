// @vitest-environment jsdom
// made-up values only
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ASSUMPTIONS, fakeShop } from './fakeShop'
import { MakeOrBuy } from './MakeOrBuy'
import { NO_SHOCKS } from './shocks'
import type { Assumptions, Summary } from './types'

let sent: ReturnType<typeof fakeShop>
beforeEach(() => {
  sent = fakeShop()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const show = (price: number | null) => render(
  <MakeOrBuy config={{}} qty={100} price={price} shocks={{ ...NO_SHOCKS, pork: 50 }} assumptions={ASSUMPTIONS as unknown as Assumptions}
    summary={{ break_even_qty: 40, hand: { break_even_qty: 120 } } as Summary} />)
const cells = (row: HTMLElement) => within(row).getAllByRole('cell').map((c) => c.textContent)

it('says what the menu price earns a day 10% either side, with the shocks and volume set above', async () => {
  show(1)
  const row = (await screen.findByRole('button', { name: 'Menu price, profit' })).closest('tr')!
  expect(cells(row)).toEqual(['Menu price, profit', '$0.90 → $66', '$1.10 → $86']) // (0.90 - 0.24) x 100, (1.10 - 0.24) x 100
  const bodies = sent.filter(([path]) => path === '/api/optimize').map(([, body]) => body).filter((b) => 'menu_price' in (b as object))
  expect(bodies).toMatchObject([0.9, 1.1].map((menu_price) => ({ menu_price, qty_per_day: 100, shocks: { pork: 50 } })))
})

it('says the break-evens leave the price shocks out', async () => {
  show(1)
  await screen.findByText('Break-evens at today\'s prices, without the shocks set below.')
})

it('has a row for each input that moves the break-even, and no menu price row without a price', async () => {
  show(null)
  const table = await screen.findByRole('table')
  expect(within(table).getAllByRole('row').slice(1).map((r) => cells(r)[0])).toEqual(['Rent, energy, water', 'Weight match', 'Supplier passthrough', 'Operator min. shift', 'Prep hours'])
})

it('works out the machine’s break-even without prep and with two hours of it', async () => {
  vi.unstubAllGlobals()
  fakeShop({ '/api/cost/sweep': ({ quantities, config }: { quantities: number[]; config: Record<string, unknown> }) => ({
    ok: true, notes: [], machine_payback: { qty: 0, missing: [] }, points: quantities.map((qty) => ({ qty, make_per_dumpling: 1, buy_per_dumpling: 1, cheaper: 'tie' })),
    break_even_qty: [config.labor_mode === 'machine' ? 50 + 30 * Number(config.prep_hours_per_day) : 1] }) })
  show(null)
  expect(cells((await screen.findByRole('button', { name: 'Prep hours' })).closest('tr')!)).toEqual(['Prep hours', '0 h → 50', '2 h → 110'])
})

it('gives the machine’s operator no minimum shift, then the hand folder’s', async () => {
  show(null)
  const row = (await screen.findByRole('button', { name: 'Operator min. shift' })).closest('tr')!
  expect(cells(row)).toEqual(['Operator min. shift', 'none → 40', '3 hr → 40'])
  await within(row).findByTitle('Machine operator is existing staff paid by the minute (my choice). With the same 3-hour minimum as a hand folder, the machine still wins at 100/day.')
  const swept = sent.filter(([path]) => path === '/api/cost/sweep').map(([, body]) => (body as { config: object }).config)
  expect(swept).toEqual(expect.arrayContaining([0, 3].map((h) => ({ labor_mode: 'machine', operator_min_shift_hours: h }))))
  expect(swept).toContainEqual({ labor_mode: 'cheaper', passthrough_pct: 0.3 }) // the other rows still pick the cheaper way
  // who wins is worked out with the sliders above, like the best plan
  expect(sent.map(([, body]) => body)).toContainEqual({ qty_per_day: 100, shocks: { pork: 50, flour: 0, cabbage: 0, seasoning: 0, fuel: 0, rent_energy: 0 }, config: { operator_min_shift_hours: 3 } })
})
