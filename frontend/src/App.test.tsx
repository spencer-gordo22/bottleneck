// @vitest-environment jsdom
// the whole page against a made-up server: what you move or type reaches the best plan and its tiles
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { ADDS, copies, fakeShop, plan, plansIn } from './fakeShop'
import { dollars, money, pct } from './format'
import { sessionId, startOver } from './session'

let sent: ReturnType<typeof fakeShop>
const asked = () => sent.filter(([path]) => path === '/api/optimize').map(([, body]) => body as { shocks: Record<string, number> })
/** the number on a tile, by its label */
const tile = (label: string) => [...document.querySelectorAll('.tile')].find((t) => t.querySelector('.label')?.textContent === label)?.querySelector('button')?.textContent

const costs = (cost: string) => waitFor(() => expect(tile('cost / dumpling')).toBe(cost))

/** the chart of costs by volume and what moves it, which asks for the most */
const openVolume = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Fixed costs vs volume (Potter ch. 4)' }))
  await screen.findByRole('button', { name: 'Menu price' })
}

const openWeeks = () => fireEvent.click(screen.getByRole('button', { name: 'Price shocks and buffers (Potter ch. 1)' }))

let log: object[]
beforeEach(async () => {
  log = []
  startOver() // each test is a new visitor
  sent = fakeShop({ '/api/decisions': () => log })
  render(<App />)
  await screen.findByText('Best plan: make with a machine.')
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('price shock sliders', () => {
  const move = (name: string, to: number) => fireEvent.change(screen.getByRole('slider', { name: `${name} price change` }), { target: { value: String(to) } })
  /** what the sliders say, All first */
  const says = () => [...document.querySelectorAll('.sliders strong')].map((s) => s.textContent)

  it.each([['Pork', 'pork'], ['Flour', 'flour'], ['Cabbage', 'cabbage'], ['Seasoning', 'seasoning'], ['Fuel', 'fuel'], ['Kitchen costs', 'rent_energy']] as const)('%s changes the tiles and the next 16 weeks', async (name, key) => {
    openWeeks()
    fireEvent.change(screen.getByRole('slider', { name: `${name} price change` }), { target: { value: '50' } })
    const cost = 0.2 + ADDS[key]
    await waitFor(() => expect([tile('cost / dumpling'), tile('margin'), tile('Dumpling profit / day')]).toEqual([money(cost), pct(1 - cost), dollars((1 - cost) * 100)]))
    expect(asked().at(-1)?.shocks).toEqual({ pork: 0, flour: 0, cabbage: 0, seasoning: 0, fuel: 0, rent_energy: 0, [key]: 50 })
    const weeks = () => sent.filter(([path]) => path === '/api/scenario').map(([, body]) => body as { shocks: Record<string, number> })
    expect(weeks().at(-1)?.shocks).toEqual({ pork: 0, flour: 0, cabbage: 0, seasoning: 0, gas: 0, rent_energy: 0, [key === 'fuel' ? 'gas' : key]: 0.5 })
  })

  it('All sets the other six, which still move one by one after', async () => {
    const shocks = { pork: 50, flour: 50, cabbage: 50, seasoning: 50, fuel: 50, rent_energy: 50 }
    expect(says()).toEqual(Array(7).fill('0%'))
    move('All', 50)
    expect(says()).toEqual(Array(7).fill('+50%'))
    await waitFor(() => expect(asked().at(-1)?.shocks).toEqual(shocks))

    move('Flour', 20)
    expect(says()).toEqual(['mixed', '+50%', '+20%', '+50%', '+50%', '+50%', '+50%'])
    expect(screen.getByRole('slider', { name: 'All price change' }).getAttribute('aria-valuetext')).toBe('mixed')
    await waitFor(() => expect(asked().at(-1)?.shocks).toEqual({ ...shocks, flour: 20 }))

    move('All', 10)
    expect(says()).toEqual(Array(7).fill('+10%'))
  })

  it('a finger that lands on a slider to scroll the page changes nothing', async () => {
    const says = () => [...document.querySelectorAll('.controls ~ * strong, #kitchen .field strong')].map((s) => s.textContent)
    move('Flour', 20) // so All has more than one number to put back
    const before = says()
    for (const slider of screen.getAllByRole('slider')) {
      fireEvent.pointerDown(slider)
      fireEvent.change(slider, { target: { value: slider.getAttribute('max') } })
      expect(says()).not.toEqual(before)
      fireEvent.pointerCancel(slider)
      expect(says()).toEqual(before)
    }
  })

  it.each([50, -15])('All goes straight back to 0 when only one had moved, to %i', (to) => {
    move('Cabbage', to)
    expect(says()[0]).toBe('mixed')
    move('All', 0) // no event fires if its handle is at 0 already
    expect(says()).toEqual(Array(7).fill('0%'))
  })

  it('marks the supplier on the chart only when a price it passes on moves', async () => {
    openWeeks()
    await screen.findByText('Hand', { selector: '#history *' })
    expect(screen.queryByText(/frozen price changes/)).toBeNull()
    move('Kitchen costs', 50)
    move('Fuel', 50)
    await waitFor(() => expect(asked().at(-1)?.shocks).toMatchObject({ rent_energy: 50, fuel: 50 }))
    expect(screen.queryByText(/frozen price changes/)).toBeNull()
    move('Seasoning', 5)
    await screen.findByText(/frozen price changes/)
  })

  describe('All, when its handle is already there', () => {
    const all = () => screen.getByRole('slider', { name: 'All price change' })
    it.each([
      ['a press', () => { fireEvent.pointerDown(all(), { button: 0 }); fireEvent.pointerUp(all()) }],
      ['the End key', () => { fireEvent.keyDown(all(), { key: 'End' }); fireEvent.keyUp(all(), { key: 'End' }) }],
    ])('sets the other six on %s', (_, push) => {
      move('Pork', 50)
      push()
      expect(says()).toEqual(Array(7).fill('+50%'))
    })

    it.each([
      ['a right click', () => { fireEvent.pointerDown(all(), { button: 2 }); fireEvent.pointerUp(all(), { button: 2 }) }],
      ['a press that began elsewhere', () => fireEvent.pointerUp(all())],
      ['a touch that turns into a scroll', () => { fireEvent.pointerDown(all(), { button: 0 }); fireEvent.pointerCancel(all()); fireEvent.pointerUp(all()) }],
      ['tabbing in and out', () => { fireEvent.keyUp(all(), { key: 'Tab' }); fireEvent.keyDown(all(), { key: 'Tab' }); fireEvent.keyUp(all(), { key: 'Tab' }) }],
    ])('leaves them alone on %s', (_, touch) => {
      move('Pork', 50)
      touch()
      expect(says()).toEqual(['mixed', '+50%', ...Array(5).fill('0%')])
    })
  })
})

describe('menu price', () => {
  it('changes the margin and the profit a day', async () => {
    fireEvent.change(screen.getByRole('spinbutton', { name: 'menu price, $' }), { target: { value: '2' } })
    await waitFor(() => expect([tile('margin'), tile('Dumpling profit / day')]).toEqual(['90%', '$180'])) // (2 - 0.20) / 2, 1.80 x 100
  })

  it('goes back to the shop’s own price when cleared', async () => {
    const box = screen.getByRole('spinbutton', { name: 'menu price, $' })
    fireEvent.change(box, { target: { value: '2' } })
    await waitFor(() => expect(tile('margin')).toBe('90%'))
    fireEvent.change(box, { target: { value: '' } })
    await waitFor(() => expect(tile('margin')).toBe('80%'))
    expect(asked().at(-1)).not.toHaveProperty('menu_price')
  })
})

it('works out every section with the staff you type, and never calls that a decision', async () => {
  const last = (path: string) => (sent.filter(([p]) => p === path).at(-1)![1] as { config: object }).config
  await openVolume()
  openWeeks()
  fireEvent.click(screen.getByRole('button', { name: 'Hand' }))
  fireEvent.change(screen.getByRole('spinbutton', { name: 'staff, by hand' }), { target: { value: '3' } })
  await waitFor(() => {
    for (const path of ['/api/optimize', '/api/cost/sweep', '/api/scenario', '/api/simulate']) expect(last(path)).toMatchObject({ folders: 3 })
  })
  expect((await screen.findByTitle(/^3 people fold together/)).title).toMatch(/\nPeople folding: you changed this\. Your shop's own is 1\. My choice: made up$/)
  expect(document.body.innerHTML).not.toContain('Set by a decision')
})

it('asks no more for a step of the mix slider than for one of the price shocks', async () => {
  await openVolume()
  openWeeks()
  await screen.findByText('Hand', { selector: '#history *' })
  const before = sent.length
  fireEvent.change(screen.getByRole('slider', { name: 'Mixed, share folded by hand' }), { target: { value: '0.3' } })
  await new Promise((r) => setTimeout(r, 2500)) // longer than anything waits before it asks
  const after = sent.slice(before)
  const count = (path: string) => after.filter(([p]) => p === path).length
  expect([plansIn(after).length, ...['/api/cost/sweep', '/api/scenario', '/api/simulate'].map(count)]).toEqual([5, 2, 1, 1]) // what backend/limits.py counts on
  expect(after.length).toBe(7) // three of the plans come in one request
  expect([...plansIn(after), ...after.filter(([p]) => !p.startsWith('/api/optimize')).map(([, body]) => body as { config: object })]
    .every(({ config }) => config && 'hand_share' in config)).toBe(true)
})

/** what the sidebar calls each section, and its title */
const NAV = [['Costs', 'Cost per dumpling'], ['Time', 'Time to make one dumpling'], ['Setup and ROI', 'Setup cost and ROI'],
  ['Ontology', 'Ontology'], ['Bottlenecks', 'Slowest step (Potter ch. 6)'], ['Historical prices', 'Past prices'],
  ['CA prices', 'California prices'], ['Decisions', 'Decisions']]
const SECTIONS = ['Summary', ...NAV.map(([, name]) => name)]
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

it('starts with only the summary and the costs open on a phone', async () => {
  cleanup()
  vi.stubGlobal('innerWidth', 390)
  render(<App />)
  await costs('$0.20')
  expect(open()).toEqual(['Summary', 'Cost per dumpling'])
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
    const box = () => screen.queryByRole('spinbutton', { name: 'menu price, $' })
    /** the words you can see in it */
    const words = () => [...document.querySelectorAll('#summary :is(h2, p)')].filter((e) => !e.closest('[hidden]')).map((e) => e.textContent)
    fireEvent.change(box()!, { target: { value: '2' } })

    fireEvent.click(title('Summary'))
    expect(words()).toEqual(['Summary'])
    expect(box()).toHaveProperty('value', '2') // the inputs stay where they are

    fireEvent.click(title('Summary'))
    expect(tile('cost / dumpling')).toBe('$0.20')
    expect(box()).toHaveProperty('value', '2')
    screen.getByText('Vendor claim: 4,800/hr')
  })
})

describe('start over', () => {
  it('asks for everything again as a new visitor, with nothing left moved, typed or open', async () => {
    expect(document.activeElement).toBe(document.body) // a first visit moves the focus nowhere
    const role = screen.getByRole('combobox', { name: 'Who are you?' })
    fireEvent.change(role, { target: { value: 'owner' } })
    fireEvent.click(screen.getByRole('button', { name: 'Buy machine' }))
    fireEvent.change(screen.getByRole('spinbutton', { name: 'menu price, $' }), { target: { value: '2' } })
    fireEvent.change(screen.getByRole('slider', { name: 'Pork price change' }), { target: { value: '50' } })
    await waitFor(() => expect([tile('cost / dumpling'), tile('margin')]).toEqual(['$0.24', '88%']))
    const [before] = new Set(sent.map(([, , session]) => session))
    const asks = sent.length

    fireEvent.click(screen.getByRole('button', { name: 'Start over' }))
    screen.getByText('Loading your shop…') // the old one is gone before the new one is here
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Start over' }))
    await waitFor(() => expect([tile('cost / dumpling'), tile('margin')]).toEqual(['$0.20', '80%']))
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

it('says in the summary that the shop is already on the best plan', () => {
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'On best plan' })
  expect([button.disabled, button.closest('#summary') !== null]).toEqual([true, true])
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

it('shows a menu price you save over the one you were trying, and keeps the other numbers you typed', async () => {
  fireEvent.change(screen.getByRole('spinbutton', { name: /menu price/ }), { target: { value: '1.2' } })
  fireEvent.change(screen.getByRole('spinbutton', { name: 'dumplings / day' }), { target: { value: '300' } })
  await decide([saved('2030-01-02 10:00:00', { menu_price_per_dumpling: 1.4 })])
  await waitFor(() => expect(screen.getByRole<HTMLInputElement>('spinbutton', { name: /menu price/ }).value).toBe('1.40'))
  expect(screen.getByRole<HTMLInputElement>('spinbutton', { name: 'dumplings / day' }).value).toBe('300')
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
  const apply = await screen.findByRole<HTMLButtonElement>('button', { name: 'Apply best plan' })
  await waitFor(() => expect(apply.disabled).toBe(false))
  fireEvent.change(screen.getByRole('spinbutton', { name: 'dumplings / day' }), { target: { value: '50' } })
  expect(apply.disabled).toBe(true)
  await waitFor(() => expect(apply.disabled).toBe(false))
})

describe('applying the best plan', () => {
  const calls = (path: string) => sent.filter(([p]) => p === path).length
  const button = (name: string) => screen.getByRole<HTMLButtonElement>('button', { name })
  const result = (decision_id: number) => ({ ok: true, decision_id, status: 'applied', changes: {}, changed: [], expected: { status: 'not_computed', missing: [] } })
  let finish: () => void

  beforeEach(async () => { // pressed, and the machine is still being bought until finish()
    cleanup()
    const held = new Promise<void>((r) => (finish = r))
    sent = fakeShop({
      '/api/summary': () => ({ ok: true, mode: calls('/api/actions/switch_mode') ? 'make' : 'buy', labor_mode: calls('/api/actions/buy_machine') ? 'machine' : 'hand',
        break_even_qty: 40, hand: { break_even_qty: 120 } }),
      '/api/optimize': (req: Parameters<typeof plan>[0]) => (req.qty_per_day === -1 ? { ok: false, error: 'a made-up refusal' } : plan(req)),
      '/api/actions/buy_machine': () => (calls('/api/actions/buy_machine') > 1 ? { ok: false, error: 'already has a machine' } : held.then(() => result(1))),
      '/api/actions/switch_mode': () => result(2),
    })
    render(<App />)
    fireEvent.change(screen.getByRole('combobox', { name: 'Who are you?' }), { target: { value: 'owner' } })
    await waitFor(() => expect(button('Apply best plan').disabled).toBe(false))
    fireEvent.click(button('Apply best plan'))
  })

  const finishesOnce = async () => {
    expect(button('Applying…').disabled).toBe(true)
    finish()
    await screen.findByRole('button', { name: 'On best plan' })
    expect([calls('/api/actions/buy_machine'), calls('/api/actions/switch_mode')]).toEqual([1, 1])
    expect(screen.queryByRole('alert')).toBeNull()
  }

  it('carries on when the summary is closed and opened again', async () => {
    fireEvent.click(button('Summary'))
    fireEvent.click(button('Summary'))
    await finishesOnce()
  })

  it('carries on when the plan fails to load and comes back', async () => {
    const qty = screen.getByRole('spinbutton', { name: 'dumplings / day' })
    fireEvent.change(qty, { target: { value: '-1' } })
    await screen.findByText(/a made-up refusal/)
    fireEvent.change(qty, { target: { value: '' } })
    await screen.findByText(/^Best plan/)
    await finishesOnce()
  })

  it('shows what changed when it finished with the summary closed', async () => {
    fireEvent.click(button('Summary'))
    finish()
    await waitFor(() => expect(calls('/api/summary')).toBe(2)) // it reloads once it's done
    fireEvent.click(button('Summary'))
    expect(await screen.findAllByText('Done. Nothing changed.')).toHaveLength(2)
  })
})

it('says your copy was reset when the best plan is applied to one that is gone, until you start over', async () => {
  cleanup()
  sent = fakeShop({ '/api/summary': () => ({ ok: true, mode: 'buy', labor_mode: 'hand', break_even_qty: 40, hand: { break_even_qty: 120 } }) })
  render(<App />)
  fireEvent.change(screen.getByRole('combobox', { name: 'Who are you?' }), { target: { value: 'owner' } })
  const apply = await screen.findByRole<HTMLButtonElement>('button', { name: 'Apply best plan' })
  await waitFor(() => expect(apply.disabled).toBe(false))
  const before = sessionId()

  copies.clear() // the server restarts
  fireEvent.click(apply)
  const notice = await screen.findByText('Your copy was reset when the server restarted.')
  expect(document.activeElement).toBe(notice) // so it is read out, and what you were typing presses nothing
  await screen.findByText(/^Best plan: make with a machine/)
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
  await screen.findByText(/^Best plan: make with a machine/)
  screen.getByText('No decisions yet. Each one is saved here, with its reason.')
  expect(sent.at(-1)![2]).not.toBe(before)
  expect(sent.filter(([path]) => /actions|proposals/.test(path))).toEqual([])
})

it('can try again when the shop doesn’t load, without starting over', async () => {
  cleanup()
  let down = true
  sent = fakeShop({ '/api/summary': () => (down ? { ok: false, error: 'a made-up outage' } : { ok: true, mode: 'make', labor_mode: 'machine', break_even_qty: 40, hand: { break_even_qty: 120 } }) })
  render(<App />)
  await screen.findByText(/a made-up outage/)
  down = false
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await screen.findByRole('button', { name: 'On best plan' })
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
  await screen.findByText(/a made-up refusal/)
  await waitFor(() => expect(asks()).toBe(before + 1))
  expect(screen.getByRole('textbox', { name: /Why\?/ })).toHaveProperty('value', 'a made-up reason')
})
