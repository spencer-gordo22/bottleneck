// @vitest-environment jsdom
// made-up values only
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeShop } from './fakeShop'
import { Groups, ObjectPanel, Shop } from './Shop'
import { NO_SHOCKS } from './shocks'
import type { Decision, ObjectDetail, ObjectList, Role } from './types'
import { GROUPS, LINKS, propValue, TYPES } from './words'

afterEach(cleanup)

const PORK: ObjectDetail = {
  ok: true,
  type: 'ingredient',
  id: 'pork',
  name: 'Pork',
  properties: [
    { key: 'inventory_pork_lbs', value: 12, unit: 'lb', source: 'a made-up count of pork_g', kind: 'assumed' },
    { key: 'cabbage_usd_per_lb', value: 2, unit: 'USD/lb', source: 'a made-up price list', kind: 'sourced' },
  ],
  links_out: [{ link_name: 'priced_by', type: 'price_series', id: 'APU0000FD4101', name: 'Pork price', properties: {} }],
  links_in: [{ link_name: 'requires', type: 'recipe', id: 'house', name: 'House dumpling', properties: { grams: 7, kind: 'sourced', source: 'a made-up recipe' } }],
  actions: [
    { action: 'order_supplies', roles: ['kitchen_manager', 'owner'], allowed: false },
    { action: 'change_recipe', roles: ['kitchen_manager', 'owner'], allowed: false },
  ],
  history: [{ id: 3, action: 'order_supplies', role: 'owner', at: '2026-01-01 10:00:00', reason: 'ran low',
    status: 'applied', link_name: 'changed', properties: { keys: ['inventory_pork_lbs'] } }],
}

const LOG: Decision[] = [{ id: 8, action: 'propose_change', role: 'prep_cook', at: '2026-01-02 10:00:00', reason: 'hands hurt',
  status: 'proposed', proposal_id: null, inputs_json: { action: 'buy_machine', inputs: {} }, changes_json: {}, config_json: {},
  prices_json: {}, expected_json: { status: 'not_computed', missing: [] }, proposal_status: 'proposed' }]

const panel = (d: ObjectDetail, role: Role | null) =>
  renderToStaticMarkup(<ObjectPanel now={{ mode: 'make', labor_mode: 'hand' }} d={d} log={LOG} role={role} onOpen={() => {}} onAct={() => {}} />)

describe('Groups', () => {
  const lists: ObjectList[] = [
    { ok: true, type: 'station', objects: [{ type: 'station', id: 'fold', name: 'Fold' }, { type: 'station', id: 'steam', name: 'Steam' }] },
    { ok: true, type: 'shop', objects: [{ type: 'shop', id: 'shop', name: 'Your shop' }] },
  ]
  it('is a row of closed groups, each opening its kinds and their objects below the row', () => {
    const { container } = render(<Groups lists={lists} log={LOG} onOpen={() => {}} />)
    const [core, production, materials, commercial] = screen.getAllByRole('button')
    expect(core.parentElement).toBe(commercial.parentElement)
    expect([core, production, materials, commercial].map((b) => [b.textContent, b.getAttribute('aria-expanded')])).toEqual(
      [['Core (1)', 'false'], ['Production (2)', 'false'], ['Materials (0)', 'false'], ['Commercial (0)', 'false']])
    const shown = () => [...container.querySelectorAll('h3, .label, .obj-card')].map((c) => c.textContent)
    fireEvent.click(production)
    fireEvent.click(core)
    expect(production.getAttribute('aria-expanded')).toBe('true')
    expect(shown()).toEqual(['Core', 'Shop (1)', 'Your shop', 'Production', 'Stations (2)', 'Fold', 'Steam']) // in the buttons' order
    fireEvent.click(production)
    expect([production.getAttribute('aria-expanded'), shown()]).toEqual(['false', ['Core', 'Shop (1)', 'Your shop']])
  })

  it('has a place for every kind of object', () => {
    expect(GROUPS.flatMap(([, types]) => types).sort()).toEqual(Object.keys(TYPES).sort())
  })
})

describe('Shop', () => {
  it('says what the objects are before they load', () => {
    const html = renderToStaticMarkup(<Shop version={0} now={{ mode: 'make', labor_mode: 'hand' }} open={null} onOpen={() => {}} onClose={() => {}} role={null} shocks={NO_SHOCKS}
      config={{}} assumptions={{}} log={[]} onChanged={() => {}} />)
    expect(html).toMatch(/<h2><button [^>]*>Ontology<\/button><\/h2>.*title="Every number belongs to an object\. [^"]*">\?</)
  })
})

it('shows every kind of object the one request answers with', async () => {
  const kind = (type: string, ...names: string[]) => ({ type, count: names.length, objects: names.map((name) => ({ type, id: name, name })) })
  const asked = fakeShop({ '/api/objects': () => ({ ok: true, types: [kind('shop', 'A made-up shop'), kind('station', 'Fold', 'Steam')] }) })
  render(<Shop version={0} now={{ mode: 'make', labor_mode: 'hand' }} open={null} onOpen={() => {}} onClose={() => {}} role={null} shocks={NO_SHOCKS}
    config={{}} assumptions={{}} log={[]} onChanged={() => {}} />)
  await screen.findByRole('button', { name: 'Core (1)' })
  await screen.findByRole('button', { name: 'Production (2)' })
  expect(asked.map(([path]) => path)).toEqual(['/api/objects'])
})

it('closes the side panel with Escape, also after tabbing out of it, and keeps it when the ontology is closed', () => {
  const onClose = vi.fn()
  vi.stubGlobal('fetch', () => new Promise(() => {}))
  render(<Shop version={0} now={{ mode: 'make', labor_mode: 'hand' }} open={{ type: 'shop', id: 'shop', name: 'Your shop' }} onOpen={() => {}} onClose={onClose} role={null} shocks={NO_SHOCKS}
    config={{}} assumptions={{}} log={[]} onChanged={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'Ontology' }))
  expect(screen.getByText('Loading your shop…').closest('[hidden]')).not.toBeNull()
  screen.getByRole('complementary', { name: 'Your shop' })
  fireEvent.keyDown(document.body, { key: 'Escape' })
  expect(onClose).toHaveBeenCalledTimes(1)
  vi.unstubAllGlobals()
})

describe('ObjectPanel', () => {
  it('shows each number with where it comes from, sourced and guessed told apart', () => {
    const html = panel(PORK, 'owner')
    expect(html).toContain('<span class="tag kind-assumed">my choice</span>')
    expect(html).toContain('<span class="tag kind-sourced">sourced</span>')
    expect(html).toContain('a made-up count of pork in each dumpling')
    expect(html).toContain('12 lb')
  })

  it('shows links both ways as chips; objects can be opened, actions cannot', () => {
    const html = panel(PORK, 'owner')
    expect(html).toContain('<button class="chip">price from <strong>Pork price</strong></button>')
    expect(html).toContain('<button class="chip">required by <strong>House dumpling</strong></button>')
    expect(html).toMatch(/<button [^>]*title="Source: a made-up recipe">7 g</)
    const role = panel({ ...PORK, type: 'role', links_out: [{ link_name: 'can_do', type: 'action', id: 'propose_change', name: 'Suggest a change to the owner', properties: {} }], links_in: [] }, 'owner')
    expect(role).toContain('<button class="chip">can <strong>Suggest change</strong></button>')
  })

  it('shows the way work moves through the stations in one line, the open one marked and the others opening theirs', () => {
    const [fold, steam, serve] = ['Fold', 'Steam', 'Serve'].map((name) => ({ type: 'station' as const, id: name.toLowerCase(), name }))
    const onOpen = vi.fn()
    const station = (order?: ObjectDetail['order']) => <ObjectPanel now={{ mode: 'make', labor_mode: 'hand' }} d={{ ...PORK, ...steam, order }} log={LOG} role="owner" onOpen={onOpen} onAct={() => {}} />
    const { rerender } = render(station([serve, steam, fold])) // the server's order, whatever it is
    const line = screen.getByRole('group', { name: 'The order work moves through the stations' })
    expect(line.textContent).toBe('Serve→Steam→Fold')
    expect(line.querySelector('[aria-current=true]')!.textContent).toBe('Steam')
    const others = within(line).getAllByRole('button')
    expect(others.map((b) => b.textContent)).toEqual(['Serve', 'Fold'])
    fireEvent.click(others[1])
    expect(onOpen).toHaveBeenCalledWith(fold)
    rerender(station())
    expect(screen.queryByRole('group')).toBeNull()
  })

  it('lists the decisions that changed it', () => {
    expect(panel(PORK, 'owner')).toContain('<strong>#3 Order supplies</strong> · Owner · <span class="muted">“ran low”</span>')
    expect(panel({ ...PORK, history: [] }, 'owner')).toContain('None yet.')
  })

  it('greys out actions this role cannot take, with the reason on hover', () => {
    const html = panel(PORK, 'prep_cook')
    expect(html).toContain('<span title="Only the owner or kitchen manager can do this."><button disabled="">Order supplies</button></span>')
    const allowed = panel({ ...PORK, actions: PORK.actions.map((a) => ({ ...a, allowed: true })) }, 'owner')
    expect(allowed).toContain('<span><button>Order supplies</button></span>')
    expect(panel({ ...PORK, actions: PORK.actions.map((a) => ({ ...a, allowed: null })) }, null)).toContain(
      'title="Pick your role at the top first."')
  })

  it('goes by the role that is picked, when what it shows was loaded for another one', () => {
    const frozen = (allowed: boolean): ObjectDetail => ({ ...PORK, type: 'supplier', id: 'frozen', name: 'Frozen dumpling supplier', actions: [{ action: 'switch_mode', roles: ['owner'], allowed }] })
    expect(panel(frozen(true), 'prep_cook')).toContain('<span title="Only the owner can do this."><button disabled="">Switch to buying</button></span>')
    expect(panel(frozen(true), null)).toContain('<span title="Pick your role at the top first."><button disabled="">')
    expect(panel(frozen(false), 'owner')).toContain('<span><button>Switch to buying</button></span>') // the form opens for them
  })

  it('puts the open form right under the buttons, above the numbers', () => {
    const html = renderToStaticMarkup(<ObjectPanel now={{ mode: 'make', labor_mode: 'hand' }} d={PORK} log={LOG} role="owner" onOpen={() => {}} onAct={() => {}}><i>the form</i></ObjectPanel>)
    expect(html.indexOf('the form')).toBeGreaterThan(html.indexOf('Order supplies'))
    expect(html.indexOf('the form')).toBeLessThan(html.indexOf('Numbers'))
  })

  it('says what a decision was, who made it, why, and where it stands', () => {
    const html = panel({ ...PORK, type: 'decision', id: '8', name: '#8 propose change', properties: [], links_in: [], links_out: [], actions: [], history: [] }, 'owner')
    expect(html).toContain('<h2>#8 Suggest change</h2>')
    expect(html).toContain('Suggest: buy machine · waiting for the owner')
    expect(html).toMatch(/Prep cook, [^<]*: “hands hurt”/)
    const costs = (config: Decision['config_json'], buy: number | null, was: Partial<Decision> = {}) => renderToStaticMarkup(<ObjectPanel now={{ mode: 'make', labor_mode: 'hand' }} role="owner" onOpen={() => {}} onAct={() => {}}
      d={{ ...PORK, type: 'decision', id: '8', name: '#8', properties: [], links_in: [], links_out: [], actions: [], history: [] }}
      log={LOG.map((x) => ({ ...x, ...was, config_json: config, expected_json: { status: 'computed' as const, qty_per_day: 1200, make_per_dumpling: 0.3, buy_per_dumpling: buy, cheaper: null, break_even_qty: null, notes: [] } }))} />)
    const done = { action: 'order_supplies', proposal_status: undefined } as const
    expect(costs({}, 0.5, done)).toContain('A dumpling then, at 1,200 a day before any price shocks: $0.30 to make by hand, $0.50 to buy.')
    expect(costs({ labor_mode: 'machine' }, null, done)).toContain('$0.30 to make by machine.')
    // a suggestion's costs are with the change: a suggested machine's are by machine, though the shop still folds by hand
    expect(costs({}, 0.5)).toContain('A dumpling with this change, worked out when it was suggested, at 1,200 a day before any price shocks: $0.30 to make by machine, $0.50 to buy.')
    expect(costs({}, null, { inputs_json: { action: 'change_recipe', inputs: { pork_g: 7 } } })).toContain('$0.30 to make by hand.')
    expect(html).not.toContain('Numbers')
    expect(html).not.toContain('Decisions about it')
  })

  it('shows an action like any other object, with what it can change', () => {
    const html = panel({ ...PORK, type: 'action', id: 'order_supplies', name: 'Order supplies', actions: [], history: [],
      properties: [{ key: 'rules', value: 'a made-up rule', unit: '', source: 'built into the app', kind: 'rule' }],
      links_out: [{ link_name: 'can_change', type: 'type', id: 'ingredient', name: null, properties: {} },
        { link_name: 'touches', type: 'station', id: 'fold', name: 'Fold', properties: {} }],
      links_in: [{ link_name: 'can_do', type: 'role', id: 'owner', name: 'Owner', properties: {} }] }, 'owner')
    expect(html).toContain('<span class="label">Actions</span>')
    expect(html).toContain('How it works')
    expect(html).toContain('a made-up rule')
    expect(html).toContain('<span class="tag">can change ingredients</span>')
    expect(html).toContain('<button class="chip">touches <strong>Fold</strong></button>')
    expect(html).toContain('<button class="chip">done by <strong>Owner</strong></button>')
    expect(html).not.toContain('Decisions about it')
  })

  it('shows a rule with its value and the action it applies to, and the action with its rule', () => {
    const rule = { type: 'rule' as const, id: 'min_pork_share', name: 'Pork rule' }
    const html = panel({ ...PORK, ...rule, actions: [], history: [], links_in: [],
      properties: [{ key: 'min_pork_share', value: 0.45, unit: 'share of all filling', source: 'my choice: made up', kind: 'my choice' }],
      links_out: [{ link_name: 'applies_to', type: 'action', id: 'change_recipe', name: 'Change the recipe', properties: {} }] }, 'owner')
    for (const part of ['<span class="label">Rule</span>', '<h2>Pork rule</h2>', '<strong>45%</strong>', 'my choice: made up',
      '<button class="chip">applies to <strong>Change recipe</strong></button>']) expect(html).toContain(part)
    expect(panel({ ...PORK, type: 'action', id: 'change_recipe', links_in: [{ link_name: 'applies_to', ...rule, properties: {} }] }, 'owner')).toContain(
      '<button class="chip">has to follow <strong>Pork rule</strong></button>')
  })

  it('shows a step with what goes in and what comes out', () => {
    const html = panel({ ...PORK, type: 'step', id: 'dough', name: 'Make dough', actions: [], history: [],
      properties: [{ key: 'description', value: 'made-up words', unit: '', source: 'built into the app', kind: 'rule' }],
      links_out: [{ link_name: 'consumes', type: 'ingredient', id: 'flour', name: 'Flour', properties: {} },
        { link_name: 'produces', type: 'material', id: 'dough', name: 'Dough', properties: {} }], links_in: [] }, 'owner')
    for (const part of ['<span class="label">Steps</span>', 'How it works', 'what it does', 'made-up words',
      '<button class="chip">in: <strong>Flour</strong></button>', '<button class="chip">out: <strong>Dough</strong></button>']) expect(html).toContain(part)
    expect(html).not.toContain('Decisions about it')
  })

  it('names the switch after the supplier', () => {
    const frozen: ObjectDetail = { ...PORK, type: 'supplier', id: 'frozen', name: 'Frozen dumpling supplier',
      actions: [{ action: 'switch_mode', roles: ['owner'], allowed: true }] }
    expect(panel(frozen, 'owner')).toContain('<button>Switch to buying</button>')
    expect(panel({ ...frozen, id: 'ingredients' }, 'owner')).toContain('title="Your shop makes its own already."><button disabled="">Switch to making</button>')
  })
})

describe('shop words', () => {
  it('reads each link from both ends', () => {
    expect(LINKS).toEqual({
      requires: ['requires', 'required by'], priced_by: ['price from', 'price of'], pays: ['pays', 'paid by'], supplies: ['supplies', 'supplied by'],
      can_do: ['can', 'done by'], can_approve: ['can approve or turn down', 'approved or turned down by'],
      can_change: ['can change', 'can be changed by'], touches: ['touches', 'touched by'], applies_to: ['applies to', 'has to follow'], has_station: ['has', 'in'], feeds: ['feeds', 'fed by'],
      made_at: ['made at', 'makes'], makes: ['makes', 'recipe:'], has_price: ['price set by', 'sets the price of'], installed_at: ['works at', 'has'], consumes: ['in:', 'goes into'], produces: ['out:', 'comes from'], runs_at: ['runs at', 'runs'],
      can_run: ['can run', 'run by'], works_at: ['works at', 'worked by'], changed: ['changed', 'changed by'],
      responds_to: ['answered a change in', 'answered by'],
    })
  })

  it('shows yes/no, fuel prices and an index in words', () => {
    const p = { key: 'k', source: 's', kind: 'sourced' as const }
    expect(propValue({ ...p, value: true, unit: 'yes/no' })).toBe('yes')
    expect(propValue({ ...p, value: false, unit: 'yes/no' })).toBe('no')
    expect(propValue({ ...p, value: 2.5, unit: 'USD/gal' })).toBe('$2.50 a gallon')
    expect(propValue({ ...p, value: 200, unit: 'index (1982=100)' })).toBe('200 (100 = the price in 1982)')
  })
})
