// @vitest-environment jsdom
// made-up values only
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { ASSUMPTIONS, day, fakeShop } from './fakeShop'
import { Kitchen } from './Kitchen'
import type { Assumptions, SimulateRequest, SimulationResult } from './types'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('opens on a day 5 times as busy as normal, with the slider right under the title', () => {
  const orders = { orders_per_hour: { value: [2, 3], unit: 'orders/hour, list', kind: 'assumed' as const, source: 'made up', note: '' } }
  const html = renderToStaticMarkup(<Kitchen config={{}} assumptions={orders} laborMode="hand" />)
  expect(html).toContain('<strong>5×</strong> normal')
  expect(html).toContain('25 orders') // 5 orders on a normal day
  expect(html).not.toMatch(/<\/h2><p>/)
})

/** the section in a browser, with a day of your own; returns the last thing asked of the server */
function start(answer: (req: SimulateRequest) => SimulationResult = day) {
  const sent = fakeShop({ '/api/simulate': answer })
  render(<Kitchen config={{}} assumptions={ASSUMPTIONS as unknown as Assumptions} laborMode="hand" />)
  return () => sent.at(-1)![1] as SimulateRequest
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
/** what a number says when opened */
const opened = (name: string) => {
  press(name)
  const { textContent } = screen.getByRole('note')
  press(name)
  return textContent
}
const rows = () => [...document.querySelectorAll('.bar-row')].map((r) => r.textContent)

it('folds ahead at first: the hours it took and the stock it left, with no bar for folding', async () => {
  const asked = start()
  await screen.findByText('Folded stock')
  expect(asked().fold_ahead).toBe(true)
  expect(screen.getByRole('button', { name: 'Fold ahead' }).getAttribute('aria-pressed')).toBe('true')
  expect(rows()).toEqual(['Foldingdone before open: 7.1 h', 'Folded stock1,234 dumplings at open', expect.stringMatching(/^Steaming40%/), 'Serving20%'])
  expect(screen.getAllByRole('img')).toHaveLength(2)
  expect(opened('7.1 h')).toBe('Hours of folding alone, for one person. Nothing here checks that they fit in a morning.')
  expect(opened('1,234 dumplings')).toBe('Folded in the morning prep block (cost model); a buffer between stations (Potter).')
  expect(opened('All 9 orders')).toContain('folds exactly enough for the day')
})

it('folds to order when asked: folding gets its bar and there is no stock', async () => {
  const asked = start()
  press('Fold to order')
  await screen.findByRole('img', { name: /^Folding: 20%/ })
  expect(asked().fold_ahead).toBe(false)
  expect(screen.queryByText('Folded stock')).toBeNull()
  expect(opened('All 9 orders')).not.toContain('exactly enough')
})

it('never says folding took no time', async () => {
  start((req) => ({ ...day(req), folded_stock: { at_open: 3, hours: 0.01 } }))
  await screen.findByRole('button', { name: '<0.1 h' })
})

it('draws the stations in the order the shop has them', async () => {
  start((req) => ({ ...day(req), order: ['serve', 'fold', 'steam'] }))
  await screen.findByText('Folded stock')
  expect(rows().map((r) => r!.match(/^(Folded stock|[A-Z][a-z]+ing)/)![0])).toEqual(['Serving', 'Folding', 'Folded stock', 'Steaming'])
})

it('offers a new or an experienced folder only by hand and to order, where it changes something', async () => {
  const asked = start()
  const offered = () => screen.queryByRole('button', { name: 'New' }) !== null
  expect(offered()).toBe(false)
  press('Fold to order')
  press('New')
  await waitFor(() => expect(asked()).toMatchObject({ fold_ahead: false, practice: 'new' }))
  press('Machine')
  expect(offered()).toBe(false)
  await waitFor(() => expect(asked()).toMatchObject({ mode: 'machine', fold_ahead: false }))
  expect(asked()).not.toHaveProperty('practice')
})

it("says how fast and steady the folder is, and that the cost keeps the new folder's speed", async () => {
  start()
  press('Fold to order')
  await screen.findByRole('button', { name: 'What practice changes' })
  expect(opened('What practice changes')).toMatch(/^An experienced folder folds 30 dumplings an hour, and the time for each one varies by about 10%\. .* by week 16\. The cost above keeps the new/)
  press('New')
  await waitFor(() => expect(opened('What practice changes')).toMatch(/^A new folder folds 20 dumplings an hour, and the time for each one varies by about 40%\./))
})

it('follows the shop when it buys a machine, unless you picked a way yourself', async () => {
  fakeShop()
  const kitchen = (laborMode: 'hand' | 'machine') => <Kitchen config={{}} assumptions={ASSUMPTIONS as unknown as Assumptions} laborMode={laborMode} />
  const pressed = () => screen.getAllByRole('button', { pressed: true })[0].textContent
  const { rerender } = render(kitchen('hand'))
  expect(pressed()).toBe('Hand')
  rerender(kitchen('machine'))
  expect(pressed()).toBe('Machine')
  fireEvent.click(screen.getByRole('button', { name: 'Hand' }))
  rerender(kitchen('machine'))
  expect(pressed()).toBe('Hand')
  await screen.findByText(/orders/)
})
