// @vitest-environment jsdom
// made-up values only
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ASSUMPTIONS, fakeShop, plan, plansIn } from './fakeShop'
import { MakeOrBuy } from './MakeOrBuy'
import { NO_SHOCKS } from './shocks'
import type { Assumptions, OptimizeRequest } from './types'

let sent: ReturnType<typeof fakeShop>
beforeEach(() => {
  sent = fakeShop()
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const show = (price: number | null, config = {}) => render(
  <MakeOrBuy config={config} qty={100} price={price} shocks={{ ...NO_SHOCKS, pork: 50 }} assumptions={ASSUMPTIONS as unknown as Assumptions} />)
const cells = (row: HTMLElement) => within(row).getAllByRole('cell').map((c) => c.textContent)

it('says what the menu price earns a day 10% either side, with the price changes and volume set above', async () => {
  show(1)
  const row = (await screen.findByRole('button', { name: 'Menu price' })).closest('tr')!
  expect(cells(row)).toEqual(['Menu price with your price changes', '$0.90 earns $66 a day', '$1.10 earns $86 a day']) // (0.90 - 0.24) x 100, (1.10 - 0.24) x 100
  expect(plansIn(sent).filter((b) => 'menu_price' in b)).toMatchObject([0.9, 1.1].map((menu_price) => ({ menu_price, qty_per_day: 100, shocks: { pork: 50 } })))
})

it('says the break-evens leave the price changes out', async () => {
  show(1)
  const says = await screen.findByText(/^The more you sell/)
  expect(says.closest('p')!.textContent).toBe("The more you sell, the less fixed cost each dumpling carries. This uses today's prices, not your price changes.")
  expect(says.title).toMatch(/^Potter's fixed costs: .* The machine's speed is the vendor's claim, not tested\. It makes 35 g dumplings too, but the vendor doesn't say how fast\.$/)
})

it("draws the chart around the break-evens of what's typed, without the shocks", async () => {
  vi.unstubAllGlobals()
  sent = fakeShop({ '/api/optimize': (body: OptimizeRequest) => ({ ...plan(body), break_even_qty: { hand: 300.5, machine: 70 } }) })
  show(null, { folders: 3 })
  await screen.findByText(/^The more you sell/)
  expect(screen.getByRole('img', { name: 'Cost per dumpling as you sell more' })).toBeTruthy() // named by the title above it
  expect(sent[0].slice(0, 2)).toEqual(['/api/optimize', { config: { folders: 3 } }])
  const swept = sent.filter(([path]) => path === '/api/cost/sweep').map(([, body]) => body as { quantities: number[]; config: object })
  expect(swept.map((b) => b.config)).toEqual([{ folders: 3, labor_mode: 'hand' }, { folders: 3, labor_mode: 'machine' }])
  for (const { quantities } of swept) expect(quantities).toEqual(expect.arrayContaining([70, 300, 301]))
})

it('asks for the 14 cheapest plans it shows in 3 requests', async () => {
  show(1)
  await screen.findByRole('button', { name: 'Menu price' })
  expect(plansIn(sent)).toHaveLength(14)
  expect(sent.map(([path]) => path)).toEqual(['/api/optimize', '/api/cost/sweep', '/api/cost/sweep', '/api/optimize/many', '/api/optimize/many'])
})

it('says so, and shows no break-evens, when one of them is refused', async () => {
  vi.unstubAllGlobals()
  fakeShop({ '/api/optimize/many': ({ plans }: { plans: OptimizeRequest[] }) =>
    (plans.length === 10 ? { ok: false, error: 'a made-up refusal' } : { ok: true, results: plans.map(plan) }) })
  show(1)
  expect((await screen.findByText(/a made-up refusal/i)).textContent).toMatch(/what moves it/)
  expect(screen.queryByRole('table')).toBeNull()
})

it('has a row for each input that moves the break-even, and no menu price row without a price', async () => {
  show(null)
  const table = await screen.findByRole('table')
  expect(within(table).getAllByRole('row').slice(1).map((r) => cells(r)[0])).toEqual(
    ['Kitchen costs', 'Equal weight', 'Share passed on', 'Operator pay', 'Prep cleanup'].map((name) => `${name} (no effect today)`)) // the made-up server always says the same
})

it('works out the machine’s break-even without the prep cleanup and with an hour of it', async () => {
  vi.unstubAllGlobals()
  fakeShop({ '/api/optimize': (body: OptimizeRequest) => ({ ...plan(body), break_even_qty: { hand: 1, machine: 50 + Number(body.config?.prep_cleanup_minutes_per_day) } }) })
  show(null)
  expect(cells((await screen.findByRole('button', { name: 'Prep cleanup' })).closest('tr')!)).toEqual(['Prep cleanup', 'none → 50', '60 min → 110'])
})

it('gives the machine’s operator no minimum shift, then the hand folder’s', async () => {
  show(null)
  const row = (await screen.findByRole('button', { name: 'Operator pay' })).closest('tr')!
  expect(cells(row)).toEqual(['Operator pay (no effect today)', 'by the minute → 40', '3-hour minimum → 40'])
  await within(row).findByTitle("The machine operator is existing staff, paid by the minute (my choice). With a hand folder's 3-hour minimum, the machine still wins at 100 a day.")
  const asked = plansIn(sent).map((b) => b.config)
  expect(asked).toEqual(expect.arrayContaining([0, 3].map((h) => ({ labor_mode: 'machine', operator_min_shift_hours: h }))))
  expect(asked).toContainEqual({ passthrough_pct: 0.3 }) // the other rows: whichever way is cheaper
  expect(asked).toContainEqual({ buy_dumpling_g: 11 }) // equal weight switched off: 4 + 3 + 2 of flour with half its weight in water + 1
  // who wins is worked out with the prices set above, like the cheapest plan
  expect(plansIn(sent)).toContainEqual({ qty_per_day: 100, shocks: { pork: 50, flour: 0, cabbage: 0, seasoning: 0, fuel: 0, rent_energy: 0 }, config: { operator_min_shift_hours: 3 } })
})
