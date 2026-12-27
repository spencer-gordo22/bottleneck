// @vitest-environment jsdom
// the whole page against a made-up server: what you move or type reaches the cheapest plan and its tiles
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { ADDS, ASSUMPTIONS, copies, fakeShop, plan, plansIn } from './fakeShop'
import { dollars, money, pct } from './format'
import { sessionId, startOver } from './session'
import type { OptimizeRequest } from './types'
import { INGREDIENTS } from './words'

let sent: ReturnType<typeof fakeShop>
const asked = () => sent.filter(([path]) => path === '/api/optimize').map(([, body]) => body as { shocks: Record<string, number> })
/** the number on a tile, by its label */
const tile = (label: string) => [...document.querySelectorAll('.tile')].find((t) => t.querySelector('.label')?.textContent === label)?.querySelector('button')?.textContent

const costs = (cost: string) => waitFor(() => expect(tile('cost each')).toBe(cost))

/** the chart of costs by volume and what moves it, which asks for the most */
const openVolume = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Fixed costs (Potter ch. 4)' }))
  await screen.findByRole('cell', { name: 'Menu price' })
}

const openWeeks = () => fireEvent.click(screen.getByRole('button', { name: 'Price changes (Potter ch. 1)' }))

const box = (name: string) => screen.getByRole<HTMLInputElement>('spinbutton', { name })
/** types a number in a box and leaves it */
const type = (name: string, value: string | number) => {
  fireEvent.change(box(name), { target: { value: String(value) } })
  fireEvent.blur(box(name))
}

let log: object[]
beforeEach(async () => {
  log = []
  startOver() // each test is a new visitor
  sent = fakeShop({ '/api/decisions': () => log })
  render(<App />)
  await screen.findByText('Cheapest plan: make with a machine.')
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('price changes', () => {
  const move = (name: string, to: number) => type(`${name} price change, percent`, to)
  /** what the boxes say, All first; empty = mixed */
  const says = () => [...document.querySelectorAll<HTMLInputElement>('.changes input')].map((i) => i.value)

  it.each([['pork', 'pork'], ['flour', 'flour'], ['cabbage', 'cabbage'], ['seasoning', 'seasoning'], ['gas', 'fuel'], ['rent_energy', 'rent_energy']] as const)('%s changes the tiles and the next 16 weeks', async (box, key) => {
    openWeeks()
    move(INGREDIENTS[box], 50)
    const cost = 0.2 + ADDS[key]
    await waitFor(() => expect([tile('cost each'), tile('profit margin'), tile('dumpling profit a day')]).toEqual([money(cost), pct(1 - cost), dollars((1 - cost) * 100)]))
    expect(asked().at(-1)?.shocks).toEqual({ pork: 0, flour: 0, cabbage: 0, seasoning: 0, fuel: 0, rent_energy: 0, [key]: 50 })
    const weeks = () => sent.filter(([path]) => path === '/api/scenario').map(([, body]) => body as { shocks: Record<string, number> })
    expect(weeks().at(-1)?.shocks).toEqual({ pork: 0, flour: 0, cabbage: 0, seasoning: 0, gas: 0, rent_energy: 0, [box]: 0.5 })
  })

  it('All sets the other six, which still move one by one after', async () => {
    const shocks = { pork: 50, flour: 50, cabbage: 50, seasoning: 50, fuel: 50, rent_energy: 50 }
    expect(says()).toEqual(Array(7).fill('0'))
    type('All prices, percent', 50)
    expect(says()).toEqual(Array(7).fill('50'))
    await waitFor(() => expect(asked().at(-1)?.shocks).toEqual(shocks))

    move('Flour', 20)
    expect(says()).toEqual(['', '50', '20', '50', '50', '50', '50'])
    await waitFor(() => expect(asked().at(-1)?.shocks).toEqual({ ...shocks, flour: 20 }))
  })

  it('marks the supplier on the chart only when a price it passes on moves', async () => {
    openWeeks()
    await screen.findByText('Hand', { selector: '#history *' })
    expect(screen.queryByText(/frozen price changes/)).toBeNull()
    move(INGREDIENTS.rent_energy, 50)
    move('Fuel', 50)
    await waitFor(() => expect(asked().at(-1)?.shocks).toMatchObject({ rent_energy: 50, fuel: 50 }))
    expect(screen.queryByText(/frozen price changes/)).toBeNull()
    move('Seasoning', 5)
    await screen.findByText(/frozen price changes/)
  })
})

it('a finger that lands on a slider to scroll the page changes nothing', () => {
  const says = () => document.querySelector('#kitchen .field strong')!.textContent
  const before = says()
  const slider = screen.getByRole('slider')
  fireEvent.pointerDown(slider)
  fireEvent.change(slider, { target: { value: slider.getAttribute('max') } })
  expect(says()).not.toBe(before)
  fireEvent.pointerCancel(slider)
  expect(says()).toBe(before)
})

describe('menu price', () => {
  it('changes the margin and the profit a day', async () => {
    type('Menu price, dollars', 2)
    await waitFor(() => expect([tile('profit margin'), tile('dumpling profit a day')]).toEqual(['90%', '$180'])) // (2 - 0.20) / 2, 1.80 x 100
  })

  it('goes back to the shop’s own price when cleared', async () => {
    type('Menu price, dollars', 2)
    await waitFor(() => expect(tile('profit margin')).toBe('90%'))
    type('Menu price, dollars', '')
    expect(box('Menu price, dollars').value).toBe('1.00')
    await waitFor(() => expect(tile('profit margin')).toBe('80%'))
    expect(asked().at(-1)).not.toHaveProperty('menu_price')
  })
})

it('works out every section with the staff and the machine you type, and never calls that a decision', async () => {
  const last = (path: string) => (sent.filter(([p]) => p === path).at(-1)![1] as { config: object }).config
  await openVolume()
  openWeeks()
  fireEvent.click(screen.getByRole('button', { name: 'Hand' }))
  type('Staff', 3)
  type('Steamers', 2)
  type('Machine price, dollars', 900)
  type('Machine speed, per hour', 70)
  fireEvent.click(screen.getByRole('button', { name: '3-hour minimum' }))
  await waitFor(() => {
    for (const path of ['/api/optimize', '/api/cost/sweep', '/api/scenario', '/api/simulate']) expect(last(path)).toMatchObject({ folders: 3, steamers: 2, machine_price: 900, machine_rate_per_hr: 70, operator_min_shift_hours: 3 })
  })
  expect((await screen.findByTitle(/^3 people fold together/)).title).toMatch(/\nPeople folding: you changed this\. Your shop's own is 1\. My choice: made up$/)
  expect(document.body.innerHTML).not.toContain('Set by a decision')
})

it('says under the cheapest plan what the operator’s pay does to it, the same whichever way it is paid', async () => {
  cleanup()
  sent = fakeShop({ '/api/optimize': (r: OptimizeRequest) => ({ ...plan(r), best: r.config?.operator_min_shift_hours ? 'buy' : 'machine' }) })
  render(<App />)
  const line = 'Machine wins only if the operator is existing staff paid by the minute. On a 3-hour minimum like the folder, buy frozen.'
  expect((await screen.findByText('Cheapest plan: make with a machine.')).nextElementSibling!.textContent).toBe(line)
  fireEvent.click(screen.getByRole('button', { name: '3-hour minimum' }))
  expect((await screen.findByText('Cheapest plan: buy frozen.')).nextElementSibling!.textContent).toBe(line)
})

it('tries what another plan wins at from the line under the machine, and moves the focus to the reset that undoes it', async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'under 40/day' }))
  expect(box('Dumplings a day').value).toBe('39')
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Reset Dumplings a day' }))
  await waitFor(() => expect(asked().at(-1)).toMatchObject({ qty_per_day: 39 }))
  fireEvent.click(screen.getByRole('button', { name: 'speed under 32/hr' }))
  expect(box('Machine speed, per hour').value).toBe('31')
})

it('a bad day for the folder reaches the cost, the chart, the 16 weeks and the kitchen', async () => {
  cleanup()
  const a = (value: number, unit: string) => ({ value, unit, kind: 'assumed', source: 'made up', note: '' })
  sent = fakeShop({ '/api/assumptions': () => ({ ...ASSUMPTIONS, fold_rate_per_hr: a(50, 'dumplings/hr'), folder_day_swing: a(0.1, 'fraction') }) })
  render(<App />)
  await openVolume()
  openWeeks()
  fireEvent.click(screen.getByRole('button', { name: 'Bad' }))
  await waitFor(() => {
    for (const path of ['/api/optimize', '/api/cost/sweep', '/api/scenario', '/api/simulate'])
      expect((sent.filter(([p]) => p === path).at(-1)![1] as { config: object }).config).toMatchObject({ fold_rate_per_hr: 45 })
  })
})

it('counts the steamers you type in what the summary says they can cook', async () => {
  cleanup()
  const a = (value: number, unit: string) => ({ value, unit, kind: 'assumed', source: 'made up', note: '' })
  sent = fakeShop({ '/api/assumptions': () => ({ ...ASSUMPTIONS, steamer_capacity: a(5, 'dumplings/batch'), steam_minutes: a(10, 'min/batch') }) }) // 5 every 10 minutes for 2 hours
  render(<App />)
  const said = () => [...document.querySelectorAll('#summary p')].map((e) => e.textContent).find((s) => s!.includes('steamer'))
  await waitFor(() => expect(said()).toBe('Your steamer cooks at most 60 a day. We count all 100 as sold.'))
  type('Steamers', 2)
  await waitFor(() => expect(said()).toBeUndefined())
  type('Dumplings a day', 121)
  await waitFor(() => expect(said()).toBe('Your 2 steamers cook at most 120 a day. We count all 121 as sold.'))
})

it('works out the time each step takes, and the prep, for what you typed', async () => {
  await openVolume()
  type('Dumplings a day', 120)
  type('Machine speed, per hour', 1800)
  await waitFor(() => expect(document.querySelector('#time p')!.textContent).toMatch(/^Paid prep at 120 a day: 13 min\./)) // 10 of cleanup and 0.3 of a 10 minute mix
  expect(document.querySelector('#time small')!.textContent).toMatch(/, 2 s by machine\.$/)
})

it('asks no more for a change of the mix than for one of the price changes', async () => {
  await openVolume()
  openWeeks()
  await screen.findByText('Hand', { selector: '#history *' })
  const before = sent.length
  type('Share by hand, percent', 30)
  await new Promise((r) => setTimeout(r, 2500)) // longer than anything waits before it asks
  const after = sent.slice(before)
  const count = (path: string) => after.filter(([p]) => p === path).length
  expect([plansIn(after).length, ...['/api/cost/sweep', '/api/scenario', '/api/simulate'].map(count)]).toEqual([5, 2, 1, 1]) // what backend/limits.py counts on
  expect(after.length).toBe(7) // three of the plans come in one request
  expect([...plansIn(after), ...after.filter(([p]) => !p.startsWith('/api/optimize')).map(([, body]) => body as { config: object })]
    .every(({ config }) => config && 'hand_share' in config)).toBe(true)
})

/** what the sidebar calls each section, and its title */
const NAV = [['Cost', 'Cost per dumpling'], ['Time', 'Time per step'], ['Setup cost', 'Setup cost'],
  ['Ontology', 'Ontology'], ['Slowest step', 'Slowest step (Potter on bottlenecks)'], ['Past prices', 'Past prices'],
  ['LA prices', 'LA prices'], ['Decisions', 'Decisions']]
const SECTIONS = ['Inputs', 'Summary', ...NAV.map(([, name]) => name)]
const title = (name: string) => within(screen.getByRole('main')).getByRole('button', { name })
it('goes from the inputs and the answer down to the details', () => {
  expect([...document.querySelectorAll('main h1, main h2')].map((h) => h.textContent)).toEqual(['Dumpling shop efficiency', ...SECTIONS])
})

/** the sections you can see into */
const open = () => SECTIONS.filter((name) => !document.getElementById(title(name).getAttribute('aria-controls')!)!.hidden)

it.each(SECTIONS)('%s closes and opens from its title, and nothing else does', (name) => {
  expect(open()).toEqual(SECTIONS)
  fireEvent.click(title(name))
  expect([title(name).getAttribute('aria-expanded'), open()]).toEqual(['false', SECTIONS.filter((n) => n !== name)])
  fireEvent.click(title(name))
  expect([title(name).getAttribute('aria-expanded'), open()]).toEqual(['true', SECTIONS])
})

it('collapses all and expands all from one button, which says what it will do', () => {
  const all = () => screen.getByRole('button', { name: /^(Collapse|Expand) all$/ })
  expect(all().textContent).toBe('Collapse all')
  fireEvent.click(all())
  expect([open(), all().textContent]).toEqual([[], 'Expand all'])
  fireEvent.click(title('Summary'))
  expect([open(), all().textContent]).toEqual([['Summary'], 'Expand all']) // some are still closed
  fireEvent.click(all())
  expect([open(), all().textContent]).toEqual([SECTIONS, 'Collapse all'])
})

it('starts with only the inputs, the summary and the costs open on a phone', async () => {
  cleanup()
  vi.stubGlobal('innerWidth', 390)
  render(<App />)
  await costs('$0.20')
  expect(open()).toEqual(['Inputs', 'Summary', 'Cost per dumpling'])
  fireEvent.click(screen.getByRole('button', { name: 'Expand all' }))
  expect(open()).toEqual(SECTIONS)
})

it.each(NAV)('%s in the sidebar opens its section when closed, then goes to it', (link, name) => {
  const went: unknown[] = []
  Element.prototype.scrollIntoView = function () { went.push([this === title(name).closest('section'), open()]) } // jsdom has none
  fireEvent.click(screen.getByRole('button', { name: 'Collapse all' }))
  const go = () => fireEvent.click(within(screen.getByRole('navigation', { name: 'Sections' })).getByRole('button', { name: link }))
  go()
  expect(went).toEqual([[true, [name]]]) // open by the time it scrolls, and only that one
  go()
  expect(open()).toEqual([name]) // stays open
})

describe('summary', () => {
  it('closes down to its title, and opens again as you left it', () => {
    /** the words you can see in it */
    const words = () => [...document.querySelectorAll('#summary :is(h2, p)')].filter((e) => !e.closest('[hidden]')).map((e) => e.textContent)
    type('Menu price, dollars', 2)

    fireEvent.click(title('Summary'))
    expect(words()).toEqual(['Summary'])
    expect(box('Menu price, dollars').value).toBe('2') // the inputs stay where they are

    fireEvent.click(title('Summary'))
    expect(tile('cost each')).toBe('$0.20')
    expect(box('Menu price, dollars').value).toBe('2')
    screen.getByRole('group', { name: 'Machine' }) // the costs stay open
  })
})

describe('start over', () => {
  it('asks for everything again as a new visitor, with nothing left moved, typed or open', async () => {
    expect(document.activeElement).toBe(document.body) // a first visit moves the focus nowhere
    const role = screen.getByRole('combobox', { name: 'Who are you?' })
    fireEvent.change(role, { target: { value: 'owner' } })
    fireEvent.click(screen.getByRole('button', { name: 'Buy machine' }))
    type('Menu price, dollars', 2)
    type('Pork price change, percent', 50)
    await waitFor(() => expect([tile('cost each'), tile('profit margin')]).toEqual(['$0.24', '88%']))
    const [before] = new Set(sent.map(([, , session]) => session))
    const asks = sent.length

    fireEvent.click(screen.getByRole('button', { name: 'Start over' }))
    screen.getByText('Loading your shop…') // the old one is gone before the new one is here
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Start over' }))
    await waitFor(() => expect([tile('cost each'), tile('profit margin')]).toEqual(['$0.20', '80%']))
    await waitFor(() => expect(sent.slice(asks).map(([path]) => path)).toContain('/api/objects')) // the last to be asked for
    const after = sent.slice(asks)
    expect(after.find(([path]) => path === '/api/optimize')![1]).not.toHaveProperty('menu_price') // not even the first time
    expect(new Set(after.map(([, , session]) => session)).size).toBe(1)
    expect(after[0][2]).not.toBe(before)
    expect(after.map(([path]) => path)).toEqual(expect.arrayContaining(['/api/summary', '/api/decisions', '/api/objects', '/api/optimize']))
    expect(screen.queryByRole('form', { name: 'Buy machine' })).toBeNull()
    expect(screen.getByRole('combobox', { name: 'Who are you?' })).toHaveProperty('value', 'owner') // still you
    screen.getByText('Your own copy, until you reload. Changes only affect you.')
  })
})

it('says in the summary that the shop is already on the cheapest plan', () => {
  expect(screen.getByText(/That's the cheapest plan/).closest('#summary')).not.toBeNull()
})

/** saves a decision as the owner; the server's log then reads like this */
async function decide(next: object[]) {
  fireEvent.change(screen.getByRole('combobox', { name: 'Who are you?' }), { target: { value: 'owner' } })
  fireEvent.click(screen.getByRole('button', { name: 'Switch to buying' }))
  fireEvent.change(screen.getByRole('textbox', { name: /Why\?/ }), { target: { value: 'a made-up reason' } })
  log = next
  fireEvent.click(screen.getByRole('button', { name: 'Save decision' }))
  const said = await screen.findByText('Done. What changed:')
  expect(document.activeElement).toBe(said.parentElement) // the form that had the focus is gone
}
const saved = (at: string, changes_json: object = {}) => ({ id: 1, action: 'order_supplies', role: 'owner', at, reason: 'made up', status: 'applied', proposal_id: null,
  inputs_json: { ingredient: 'pork', lbs: 1 }, changes_json, config_json: {}, prices_json: {}, expected_json: { status: 'not_computed', missing: [] } })

it('works out the cheapest plan again after a decision', async () => {
  const before = asked().length
  await decide([saved('2030-01-02 10:00:00')])
  await waitFor(() => expect(asked()).toHaveLength(before + 1))
})

it('shows the pork rule the owner changes in the log, the list of numbers and the form, without a reload', async () => {
  const least = () => screen.getByText(/^Least pork allowed:/).textContent
  const rule = () => screen.getByRole<HTMLInputElement>('spinbutton', { name: /^Least pork allowed/ })
  fireEvent.click(screen.getByRole('button', { name: 'Assumptions' }))
  expect(least()).toBe('Least pork allowed: 30%')
  fireEvent.change(screen.getByRole('combobox', { name: 'Who are you?' }), { target: { value: 'owner' } })
  fireEvent.click(screen.getByRole('button', { name: 'Change pork rule' }))
  expect(rule().value).toBe('30')
  fireEvent.change(rule(), { target: { value: '45' } })
  fireEvent.change(screen.getByRole('textbox', { name: /Why\?/ }), { target: { value: 'a made-up reason' } })
  log = [{ ...saved('2030-01-02 10:00:00', { min_pork_share: 0.45 }), action: 'change_rule', inputs_json: { min_pork_share: 0.45 } }]
  fireEvent.click(screen.getByRole('button', { name: 'Save decision' }))
  await screen.findByRole('cell', { name: 'Change the pork rule to at least 45%' })
  expect(sent.find(([path]) => path === '/api/actions/change_rule')![1]).toMatchObject({ role: 'owner', reason: 'a made-up reason', inputs: { min_pork_share: 0.45 } })
  expect(least()).toBe('Least pork allowed: 45%')
  fireEvent.click(screen.getByRole('button', { name: 'Change pork rule' }))
  expect(rule().value).toBe('45')
})

it('shows a menu price you save over the one you were trying, and keeps the other numbers you typed', async () => {
  type('Menu price, dollars', 1.2)
  type('Dumplings a day', 300)
  await decide([saved('2030-01-02 10:00:00', { menu_price_per_dumpling: 1.4 })])
  await waitFor(() => expect(box('Menu price, dollars').value).toBe('1.40'))
  expect(box('Dumplings a day').value).toBe('300')
})

it('gives the focus back when the side panel closes, to the section title if the section was closed meanwhile', async () => {
  await decide([saved('2030-01-02 10:00:00')])
  const chip = screen.getByRole('button', { name: /Ingredient supplier/ })
  const openAndClose = (meanwhile: () => void) => {
    chip.focus()
    fireEvent.click(chip)
    meanwhile()
    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    return document.activeElement
  }
  expect(openAndClose(() => {})).toBe(chip)
  expect(openAndClose(() => fireEvent.click(screen.getByRole('button', { name: 'Collapse all' })))).toBe(title('Decisions'))
})

it('keeps what you clicked where it was when the side panel makes the page narrower, and wider again', async () => {
  await decide([saved('2030-01-02 10:00:00')])
  const chip = screen.getByRole('button', { name: /Ingredient supplier/ })
  let scrolled = 0
  vi.spyOn(window, 'scrollBy').mockImplementation(((_: number, y: number) => { scrolled += y }) as typeof window.scrollBy)
  chip.getBoundingClientRect = () => ({ top: (document.querySelector('.panel') ? 900 : 100) - scrolled }) as DOMRect // 800 taller above it
  chip.focus()
  fireEvent.click(chip)
  expect([scrolled, chip.getBoundingClientRect().top]).toEqual([800, 100])
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect([scrolled, chip.getBoundingClientRect().top]).toEqual([0, 100])
})

it('waits for the plan you typed before it can be applied', async () => {
  cleanup()
  fakeShop({ '/api/summary': () => ({ ok: true, mode: 'buy', labor_mode: 'hand', break_even_qty: 40, hand: { break_even_qty: 120 } }) })
  render(<App />)
  fireEvent.change(screen.getByRole('combobox', { name: 'Who are you?' }), { target: { value: 'owner' } })
  const apply = await screen.findByRole<HTMLButtonElement>('button', { name: 'Switch to machine' })
  await waitFor(() => expect(apply.disabled).toBe(false))
  type('Dumplings a day', 50)
  expect(apply.disabled).toBe(true)
  await waitFor(() => expect(apply.disabled).toBe(false))
})

describe('applying the cheapest plan', () => {
  const calls = (path: string) => sent.filter(([p]) => p === path).length
  const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
  const result = (decision_id: number) => ({ ok: true, decision_id, status: 'applied', changes: {}, changed: [], expected: { status: 'not_computed', missing: [] } })
  let finish: () => void

  beforeEach(async () => { // pressed, and the machine is still being bought until finish()
    cleanup()
    const held = new Promise<void>((r) => (finish = r))
    sent = fakeShop({
      '/api/summary': () => ({ ok: true, mode: calls('/api/actions/buy_machine') ? 'make' : 'buy', labor_mode: calls('/api/actions/buy_machine') ? 'machine' : 'hand',
        break_even_qty: 40, hand: { break_even_qty: 120 } }),
      '/api/optimize': (req: Parameters<typeof plan>[0]) => (req.qty_per_day === -1 ? { ok: false, error: 'a made-up refusal' } : plan(req)),
      '/api/actions/buy_machine': () => (calls('/api/actions/buy_machine') > 1 ? { ok: false, error: 'already has a machine' } : held.then(() => result(1))),
    })
    render(<App />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Who are you?' }), { target: { value: 'owner' } })
    await waitFor(() => expect(button('Switch to machine').disabled).toBe(false))
    fireEvent.click(button('Switch to machine'))
  })

  const finishesOnce = async () => {
    expect(button('Switching…').disabled).toBe(true)
    finish()
    await screen.findByText(/That's the cheapest plan/)
    expect(calls('/api/actions/buy_machine')).toBe(1)
    expect(screen.queryByRole('alert')).toBeNull()
  }

  it('carries on when the summary is closed and opened again', async () => {
    fireEvent.click(button('Summary'))
    fireEvent.click(button('Summary'))
    await finishesOnce()
  })

  it('carries on when the plan fails to load and comes back', async () => {
    type('Dumplings a day', -1)
    await screen.findByText(/^Couldn't work out the cheapest plan.*a made-up refusal/i)
    type('Dumplings a day', '')
    await screen.findByText(/^Cheapest plan/)
    await finishesOnce()
  })

  it('shows what changed when it finished with the summary closed', async () => {
    fireEvent.click(button('Summary'))
    finish()
    await waitFor(() => expect(calls('/api/summary')).toBe(2)) // it reloads once it's done
    fireEvent.click(button('Summary'))
    await screen.findByText('Done. Nothing changed.')
  })
})

it('says your copy was reset when the cheapest plan is applied to one that is gone, until you start over', async () => {
  cleanup()
  sent = fakeShop({ '/api/summary': () => ({ ok: true, mode: 'buy', labor_mode: 'hand', break_even_qty: 40, hand: { break_even_qty: 120 } }) })
  render(<App />)
  fireEvent.change(screen.getByRole('combobox', { name: 'Who are you?' }), { target: { value: 'owner' } })
  const apply = await screen.findByRole<HTMLButtonElement>('button', { name: 'Switch to machine' })
  await waitFor(() => expect(apply.disabled).toBe(false))
  const before = sessionId()

  copies.clear() // the server restarts
  fireEvent.click(apply)
  const notice = await screen.findByText('Your copy was reset when the server restarted.')
  expect(document.activeElement).toBe(notice) // so it is read out, and what you were typing presses nothing
  await screen.findByText(/^Cheapest plan: make with a machine/)
  expect(sent.filter(([path]) => path.startsWith('/api/actions')).map(([path, , session]) => [path, session])).toEqual([['/api/actions/buy_machine', before]])
  expect(sent.at(-1)![2]).not.toBe(before)
  expect(screen.getByRole('combobox', { name: 'Who are you?' })).toHaveProperty('value', 'owner') // still you

  fireEvent.click(screen.getByRole('button', { name: 'Start over' }))
  screen.getByText('Your own copy, until you reload. Changes only affect you.')
})

it.each(['Switch to buying', 'Approve', 'Turn down'])('says your copy was reset as the form for “%s” opens, before you fill it in', async (name) => {
  cleanup()
  log = [{ ...saved('2030-01-02 10:00:00'), action: 'propose_change', status: 'proposed', proposal_status: 'proposed', inputs_json: { action: 'buy_machine', inputs: {} } }]
  render(<App />)
  fireEvent.change(screen.getByRole('combobox', { name: 'Who are you?' }), { target: { value: 'owner' } })
  await openVolume() // the last to load, so only the form asks after it
  const before = sessionId()
  const asks = sent.length

  copies.clear() // the server restarts
  log = []
  fireEvent.click(screen.getByRole('button', { name }))
  await screen.findByText('Your copy was reset when the server restarted.')
  expect(sent[asks]).toEqual(['/api/decisions', {}, before])
  await screen.findByText(/^Cheapest plan: make with a machine/)
  screen.getByText('No decisions yet. Each one is saved here, with its reason.')
  expect(sent.at(-1)![2]).not.toBe(before)
  expect(sent.filter(([path]) => /actions|proposals/.test(path))).toEqual([])
})

it('can try again when the shop doesn’t load, without starting over', async () => {
  cleanup()
  let down = true
  sent = fakeShop({ '/api/summary': () => (down ? { ok: false, error: 'a made-up outage' } : { ok: true, mode: 'make', labor_mode: 'machine', break_even_qty: 40, hand: { break_even_qty: 120 } }) })
  render(<App />)
  await screen.findByText(/a made-up outage/i)
  down = false
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await screen.findByText(/That's the cheapest plan/)
  expect(new Set(sent.map(([, , session]) => session)).size).toBe(1) // still the same copy
})

it('looks at the shop again when an action is refused, and keeps the form and why', async () => {
  cleanup()
  sent = fakeShop({ '/api/actions/switch_mode': () => ({ ok: false, error: 'a made-up refusal' }) })
  render(<App />)
  fireEvent.change(screen.getByRole('combobox', { name: 'Who are you?' }), { target: { value: 'owner' } })
  fireEvent.click(await screen.findByRole('button', { name: 'Switch to buying' }))
  fireEvent.change(screen.getByRole('textbox', { name: /Why\?/ }), { target: { value: 'a made-up reason' } })
  const asks = () => sent.filter(([path]) => path === '/api/decisions').length
  const before = asks()
  fireEvent.click(screen.getByRole('button', { name: 'Save decision' }))
  await screen.findByText(/a made-up refusal/i)
  await waitFor(() => expect(asks()).toBe(before + 1))
  expect(screen.getByRole('textbox', { name: /Why\?/ })).toHaveProperty('value', 'a made-up reason')
})

describe('a connection that drops while saving', () => {
  const LOST = "Couldn't save, check your connection and try again."
  /** the server gets everything, but while it's down no answer comes back */
  const line = { down: false }
  const saves = () => sent.filter(([path]) => /actions|proposals/.test(path)).map(([path, body]) => [path, body as { reason: string; request_id: string }] as const)
  beforeEach(() => {
    line.down = false
    const server = fetch
    vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
      const answer = await server(path, init)
      if (line.down) throw new TypeError('a made-up drop')
      return answer
    })
    fireEvent.change(screen.getByRole('combobox', { name: 'Who are you?' }), { target: { value: 'owner' } })
  })

  it('leaves the page, the form and all you typed, and sends the same request again', async () => {
    type('Menu price, dollars', 3)
    fireEvent.click(screen.getByRole('button', { name: 'Switch to buying' }))
    const why = screen.getByRole('textbox', { name: /Why\?/ })
    fireEvent.change(why, { target: { value: 'a made-up reason' } })
    line.down = true
    fireEvent.click(screen.getByRole('button', { name: 'Save decision' }))
    await screen.findByText(/Couldn't load the shop/) // it looked at the shop again, which got lost too
    expect(screen.getAllByRole('alert').map((x) => x.textContent)).toContain(LOST)
    expect([why.isConnected, (why as HTMLInputElement).value, box('Menu price, dollars').value]).toEqual([true, 'a made-up reason', '3'])
    SECTIONS.forEach(title) // every section is still there, with the plan and the ontology in it
    await new Promise((r) => setTimeout(r, 50))
    expect(screen.getByText(/^Cheapest plan:/)).toBeTruthy()
    expect(screen.queryByText(/Couldn't load your shop/)).not.toBeNull()
    expect(document.querySelectorAll('#shop-body .group').length).toBeGreaterThan(0)
    line.down = false
    fireEvent.click(screen.getByRole('button', { name: 'Save decision' }))
    await screen.findByText('Done. What changed:')
    const [first, again] = saves()
    expect(saves()).toHaveLength(2)
    expect(again).toEqual(first)
    expect(first[1].request_id).toMatch(/^[0-9a-f]{32}$/)
    fireEvent.click(screen.getByRole('button', { name: 'Switch to buying' })) // another form is another decision
    fireEvent.change(screen.getByRole('textbox', { name: /Why\?/ }), { target: { value: 'a made-up reason' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save decision' }))
    await waitFor(() => expect(saves()).toHaveLength(3))
    expect(saves()[2][1].request_id).not.toBe(first[1].request_id)
  })

  it('looks again after an answer to a suggestion got lost: the form stays while it waits, and the row says so once it was saved', async () => {
    const suggestion = (proposal_status: string) => ({ ...saved('2030-01-02 10:00:00'), id: 4, action: 'propose_change', inputs_json: { action: 'buy_machine', inputs: {} }, proposal_status })
    await decide([suggestion('proposed')])
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }))
    const why = screen.getByRole<HTMLInputElement>('textbox', { name: 'Why?' })
    fireEvent.change(why, { target: { value: 'fine' } })
    const server = fetch
    let took = false
    vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => {
      if (!path.endsWith('/approve')) return server(path, init)
      if (took) log = [suggestion('approved')]
      throw new TypeError('a made-up drop')
    })
    const looks = () => sent.filter(([path]) => path === '/api/objects').length // asked for last, with what the page shows now
    const send = async () => {
      const before = looks()
      fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
      await waitFor(() => expect(looks()).toBe(before + 1))
    }
    await send()
    expect((await screen.findByRole('alert')).textContent).toBe(LOST)
    expect([why.isConnected, why.value, document.activeElement]).toEqual([true, 'fine', why])
    took = true
    await send()
    const row = await screen.findByText('approved')
    expect([document.activeElement, screen.queryByRole('textbox', { name: 'Why?' })]).toEqual([row, null])
  })
})

it('gives the focus back to the button that opened a form when you cancel it', async () => {
  fireEvent.change(screen.getByRole('combobox', { name: 'Who are you?' }), { target: { value: 'owner' } })
  for (const name of ['Change recipe', 'Cancel']) {
    const button = await screen.findByRole('button', { name })
    button.focus()
    fireEvent.click(button)
  }
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Change recipe' }))
})
