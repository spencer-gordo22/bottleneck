// @vitest-environment jsdom
// made-up values only
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { ASSUMPTIONS, days, fakeShop, same } from './fakeShop'
import { Kitchen } from './Kitchen'
import type { Assumptions, Config, SimulateRequest, SimulationResult } from './types'
import { origin } from './words'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('opens on a day 5 times as busy as normal, with the slider right under the title', () => {
  const orders = { orders_per_hour: { value: [2, 3], unit: 'orders/hour, list', kind: 'assumed' as const, source: 'made up', note: '' } }
  const html = renderToStaticMarkup(<Kitchen config={{}} qty={90} source={String} assumptions={orders} laborMode="hand" />)
  expect(html).toContain('<strong>5×</strong> normal')
  expect(html).toContain('25 orders') // 5 orders on a normal day
  expect(html).toContain('</strong> normal, about ')
  expect(html).not.toMatch(/<\/h2><p>/)
})

/** the section in a browser, with days of your own; returns the last thing asked of the server */
function start(answer: (req: SimulateRequest) => SimulationResult = days, config: Config = {}) {
  const sent = fakeShop({ '/api/simulate': answer })
  const assumptions = ASSUMPTIONS as unknown as Assumptions
  render(<Kitchen config={config} qty={700} source={(k) => origin(k, assumptions, config, false)} assumptions={assumptions} laborMode="hand" />)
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
  expect(rows()).toEqual(['Foldingdone before open: 7.1 h', 'Folded stock1,234 dumplings at open', expect.stringMatching(/^Steaming40%/), 'Serving20% used'])
  expect(screen.getAllByRole('img')).toHaveLength(2)
  expect(opened('7.1 h')).toBe('Hours of folding alone, for one person at the speed the cost uses. Nothing here checks that they fit in a morning, only in a folder\'s day.\ndumplings one person folds an hour')
  expect(opened('1,234 dumplings')).toBe('Folded in the morning prep block (cost model); a buffer between stations (Potter).\ndumplings in an order')
  expect(opened('20%')).toMatch(/\nminutes to plate and hand over an order$/)
  expect(opened('All 9 orders')).toContain('folds exactly enough for each day')
})

it('says how many folders it takes when prep and folding are longer than one can work in a day', async () => {
  const folding = (hours: number) => start((req) => ({ ...days(req), folded_stock: { at_open: same(3), hours: { avg: hours, min: 6, max: 20 } } }))
  const needs = () => rows()[0]!.match(/needs .*/)?.[0]
  // 9 hours a day at most, one of them prep
  for (const [hours, said] of [[7.9, undefined], [8, undefined], [8.1, 'needs 2 folders'], [17, 'needs 2 folders'], [17.1, 'needs 3 folders']] as const) {
    folding(hours)
    await screen.findByText('Folded stock')
    expect(needs()).toBe(said)
    cleanup()
  }
  folding(8.1)
  await screen.findByText('needs 2 folders')
  expect(opened('needs 2 folders')).toBe('Prep and folding come to 9.1 h on average, too long for one folder\'s day.\ntime to make dough and filling and clean up: 1 hour a day. My choice: made up\nlongest a folder works in a day: 9 hours. My choice: made up')
  press('Machine')
  await waitFor(() => expect(needs()).toBeUndefined())
  expect(opened('8.1 h')).toContain('Nothing here checks that they fit in a morning.')
  press('Hand')
  await screen.findByText('needs 2 folders')
  press('Fold to order')
  await waitFor(() => expect(screen.queryByText('needs 2 folders')).toBeNull())
})

it('counts everyone on shift: the hours are for all of them, and it only needs more when their days are full', async () => {
  const folding = (hours: number) => start((req) => ({ ...days(req), folded_stock: { at_open: same(3), hours: same(hours) } }), { folders: 2 })
  folding(8.4) // 16.8 hours of folding and one of prep, in two days of 9
  await screen.findByText('Folded stock')
  expect(rows()[0]).toBe('Foldingdone before open: 8.4 h')
  expect(opened('8.4 h')).toMatch(/^Hours of folding alone, for 2 people together at .*\ndumplings one person folds an hour\n.*: 2\. Set by a decision\.$/)
  cleanup()
  folding(8.6)
  await screen.findByText('needs 3 folders')
  expect(opened('needs 3 folders')).toMatch(/^Prep and folding come to 18\.2 h on average, too long for 2 folders' day\.\n/)
  press('Machine')
  await waitFor(() => expect(rows()[0]).toBe('Foldingdone before open: 8.6 h'))
  expect(opened('8.6 h')).toMatch(/for the machine at .*\ndumplings the machine folds an hour$/)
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
  start((req) => ({ ...days(req), folded_stock: { at_open: same(3), hours: { avg: 0.041, min: 0.03, max: 0.12 } } }))
  await screen.findByRole('button', { name: '0.04 h' })
  expect(rows()[0]).toBe('Foldingdone before open: 0.04 h 0.03–0.1 h')
})

it('draws the stations in the order the shop has them', async () => {
  start((req) => ({ ...days(req), order: ['serve', 'fold', 'steam'] }))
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
  expect(opened('What practice changes')).toMatch(/^An experienced folder folds 30 dumplings an hour, and the time for each one varies by about 10%\. .* by week 16\. The cost above keeps the new.*\ndumplings one person folds an hour\nfold time saved .*\ndumplings folded before .*\nhow much an experienced folder's speed varies$/)
  press('New')
  await waitFor(() => expect(opened('What practice changes')).toMatch(/^A new folder folds 20 dumplings an hour, and the time for each one varies by about 40%\..*\ndumplings one person folds an hour\nhow much a new folder's speed varies$/))
})

it('shows the averages, with the lowest and highest day small next to them', async () => {
  start((req) => {
    const r = days(req)
    const steam = { ...r.stations.steam, utilization: { avg: 0.79, min: 0.71, max: 0.86 }, busy: { avg: 0.96, min: 0.9, max: 0.99 }, max_queue: { avg: 45, min: 30, max: 62 } }
    return { ...r, folded_stock: { at_open: { avg: 994.4, min: 870, max: 1110 }, hours: { avg: 5.68, min: 4.97, max: 6.34 } },
      stations: { ...r.stations, steam }, orders_ordered: { avg: 165.7, min: 145, max: 185 }, orders_unserved: { avg: 8.2, min: 3, max: 14 } }
  })
  await screen.findByText('Average of 2 simulated days.')
  expect(rows()).toEqual(['Foldingdone before open: 5.7 h 5.0–6.3 h', 'Folded stock994 dumplings at open 870–1,110', 'Steaming79% used 71–86%, running 96% of the day busiest', 'Serving20% used'])
  expect(screen.getByRole('img', { name: 'Steaming: 79% of what it can handle' })).toBeTruthy()
  expect(document.querySelector('p')!.textContent).toBe('8 of 166 orders unserved, 3–14 over 2 days')
  expect(opened('8 of 166 orders')).toMatch(/over 2 simulated days\. .* just before closing .* always give the same 2 days\..* waiting for steaming at once in a day: 45 on average, 30–62 over the 2 days\.$/)
})

it('calls two steps the busiest when they show the same percent', async () => {
  start((req) => ({ ...days(req), stations: { ...days(req).stations, serve: { ...days(req).stations.serve, utilization: same(0.396) } } }))
  await screen.findByText('Folded stock')
  expect(rows().slice(2)).toEqual([expect.stringMatching(/^Steaming40%.*busiest$/), expect.stringMatching(/^Serving40%.*busiest$/)])
})

it('says "<1" when only some days missed an order, and "All" when none did', async () => {
  start((req) => ({ ...days(req), orders_unserved: { avg: 0.6, min: 0, max: 2 } }))
  await screen.findByText('<1 of 9 orders')
  expect(document.querySelector('p')!.textContent).toBe('<1 of 9 orders unserved, 0–2 over 2 days')
  cleanup()
  start()
  await screen.findByText('All 9 orders')
  expect(document.querySelector('p')!.textContent).toBe('All 9 orders served')
})

it('follows the shop when it buys a machine, unless you picked a way yourself', async () => {
  fakeShop()
  const kitchen = (laborMode: 'hand' | 'machine') => <Kitchen config={{}} qty={90} source={String} assumptions={ASSUMPTIONS as unknown as Assumptions} laborMode={laborMode} />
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

it('gives an experienced folder the practice of the volume at the top, and asks nobody else about it', async () => {
  const asked = start()
  await screen.findByText('Folded stock')
  expect(asked().config).not.toHaveProperty('qty_per_day')
  press('Fold to order')
  await waitFor(() => expect(asked().config).toMatchObject({ qty_per_day: 700 }))
  press('New')
  await waitFor(() => expect(asked().practice).toBe('new'))
  expect(asked().config).not.toHaveProperty('qty_per_day')
})
