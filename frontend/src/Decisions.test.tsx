// @vitest-environment jsdom
// mostly renders to plain html with react-dom/server
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ActionButtons, ActionForm, WhatChanged } from './Decisions'
import { fakeShop } from './fakeShop'
import { NO_SHOCKS } from './shocks'
import type { ActionResult, Assumptions, ChangedObject, Config, RejectResult, Role } from './types'
import { oldToNew, type Now } from './words'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

/** a shop where every action would change something */
const NEITHER = { mode: null, labor_mode: 'hand' } as unknown as Now

/** each button's label -> the hover text on its wrapper, or null when it can be pressed */
function buttons(role: Role | null, now: Now = NEITHER): Record<string, string | null> {
  const html = renderToStaticMarkup(<ActionButtons role={role} now={now} onPick={() => {}} />)
  const out: Record<string, string | null> = {}
  for (const m of html.matchAll(/<span(?: title="([^"]*)")?><button(?![^>]*source-of)([^>]*)>([^<]+)<\/button><\/span>/g)) {
    expect(m[2].includes('disabled') === (m[1] !== undefined)).toBe(true) // greyed out exactly when it has a reason
    out[m[3]] = m[1] ?? null
  }
  return out
}

describe('ActionButtons', () => {
  it('lets the owner do everything', () => {
    expect(Object.values(buttons('owner')).every((why) => why === null)).toBe(true)
  })

  it('greys out owner-only actions for the kitchen manager, with the reason on hover', () => {
    const b = buttons('kitchen_manager')
    expect(b['Buy machine']).toBe('Only the owner can do this.')
    expect(b['Switch to making']).toBe('Only the owner can do this.')
    expect(b['Change pork rule']).toBe('Only the owner can do this.')
    expect(b['Order supplies']).toBeNull()
    expect(b['Change recipe']).toBeNull()
  })

  it('greys out what the shop already does or has', () => {
    const grey = (now: Now) => Object.entries(buttons('owner', now)).filter(([, why]) => why !== null)
    expect(grey({ mode: 'buy', labor_mode: 'hand' })).toEqual([['Switch to buying', 'Your shop buys frozen already.']])
    expect(grey({ mode: 'make', labor_mode: 'machine' })).toEqual([['Switch to making', 'Your shop makes its own already.'], ['Buy machine', 'You own a machine already.']])
  })

  it('leaves the prep cook only suggesting', () => {
    const b = buttons('prep_cook')
    expect(Object.entries(b).filter(([, why]) => why === null).map(([label]) => label)).toEqual(['Suggest change'])
    expect(b['Order supplies']).toBe('Only the owner or kitchen manager can do this.')
  })

  it('says why without hovering too, only when something is greyed out', () => {
    const html = (role: Role | null) => renderToStaticMarkup(<ActionButtons role={role} now={NEITHER} onPick={() => {}} />)
    expect(html('prep_cook')).toMatch(/title="[^"]*Order supplies: Only the owner or kitchen manager can do this\.[^"]*">Greyed out\?</)
    expect(html('owner')).not.toContain('Greyed out')
    expect(html(null)).not.toContain('Greyed out') // the line above the buttons says to pick a role
  })

  it('asks you to pick a role first', () => {
    expect(Object.values(buttons(null)).every((why) => why === 'Pick your role at the top first.')).toBe(true)
    expect(Object.keys(buttons(null))).toHaveLength(8)
  })
})

// made-up values
const A: Assumptions = { pork_g: { value: 4, unit: 'g/dumpling', kind: 'assumed', source: 'made up', note: '' },
  inventory_pork_lbs: { value: 3, unit: 'lb', kind: 'assumed', source: 'made up', note: '' },
  price: { value: 1, unit: 'USD', kind: 'assumed', source: 'made up', note: '' } }
const PORK: ChangedObject = { type: 'ingredient', id: 'pork', name: 'Pork', values: [{ key: 'inventory_pork_lbs', old: 3, new: 8 }] }

it('opens the recipe with one decimal, and a missing weight empty', () => {
  const html = renderToStaticMarkup(<ActionForm pick={{ action: 'change_recipe' }} role="owner" shocks={NO_SHOCKS} config={{ cabbage_g: 5.25 }} assumptions={A} onDone={() => {}} onRefused={() => {}} onCancel={() => {}} />)
  expect([...html.matchAll(/<input[^>]* value="([^"]*)"/g)].map((m) => m[1])).toEqual(['4', '5.3', '', ''])
})

it('opens the pork rule in percent, from 0 to 100, with what it is now', () => {
  const box = (config: Config) => renderToStaticMarkup(<ActionForm pick={{ action: 'change_rule' }} role="owner" shocks={NO_SHOCKS} config={config} assumptions={A} onDone={() => {}} onRefused={() => {}} onCancel={() => {}} />).match(/<input[^>]*>/)![0]
  expect(box({ min_pork_share: 0.57 })).toMatch(/type="number" min="0" max="100" .*value="57"/)
  expect(box({})).toContain('value=""') // not filled in
})

it('starts a suggestion on something the shop could still do', () => {
  const picked = (config: Config) => {
    const html = renderToStaticMarkup(<ActionForm pick={{ action: 'propose_change' }} role="prep_cook" shocks={NO_SHOCKS} config={config} assumptions={A} onDone={() => {}} onRefused={() => {}} onCancel={() => {}} />)
    return [...html.matchAll(/<option value="([^"]*)" selected/g)].map((m) => m[1])
  }
  expect(picked({})).toEqual(['buy_machine'])
  expect(picked({ mode: 'make', labor_mode: 'machine' })).toEqual(['switch_mode', 'buy'])
  expect(picked({ mode: 'buy', labor_mode: 'machine' })).toEqual(['switch_mode', 'make'])
})

describe('buying a machine', () => {
  const box = () => screen.queryByRole<HTMLInputElement>('checkbox', { name: 'Also switch to making your own, so the machine gets used.' })
  const form = (config: Config, action: 'buy_machine' | 'propose_change' = 'buy_machine') =>
    <ActionForm pick={{ action }} role="owner" shocks={NO_SHOCKS} config={config} assumptions={A} onDone={() => {}} onRefused={() => {}} onCancel={() => {}} />
  /** what saving sends */
  const saves = async (sent: ReturnType<typeof fakeShop>) => {
    fireEvent.change(screen.getByRole('textbox', { name: /Why\?/ }), { target: { value: 'made up' } })
    fireEvent.submit(screen.getByRole('form'))
    await waitFor(() => expect(sent.at(-1)![0]).toMatch(/actions/))
    return (sent.at(-1)![1] as { inputs: unknown }).inputs
  }

  it('also switches to making when the shop buys frozen, unless you untick it', async () => {
    render(form({}))
    expect(box()!.checked).toBe(true)
    expect(await saves(fakeShop())).toEqual({ also_make: true })
    cleanup()
    render(form({ mode: 'buy' }))
    fireEvent.click(box()!)
    expect(box()!.checked).toBe(false)
    expect(await saves(fakeShop())).toEqual({})
  })

  it('has nothing to ask when the shop makes its own, also once it does while the form is open', async () => {
    const sent = fakeShop()
    const { rerender } = render(form({}))
    rerender(form({ mode: 'make' }))
    expect(box()).toBeNull()
    expect(await saves(sent)).toEqual({})
  })

  it('asks the same again when the first try did go through but its answer got lost', async () => {
    let down = true
    const sent = fakeShop({ '/api/actions/buy_machine': () => { if (down) throw new TypeError('a made-up drop'); return { ok: true, decision_id: 1, status: 'applied', changes: {}, changed: [] } } })
    const { rerender } = render(form({}))
    const first = await saves(sent)
    await screen.findByRole('alert')
    down = false
    rerender(form({ mode: 'make' })) // the page looked at the shop again
    expect([first, await saves(sent)]).toEqual([{ also_make: true }, { also_make: true }])
  })

  it('asks the same in a suggestion', async () => {
    const sent = fakeShop({ '/api/actions/propose_change': () => ({ ok: true, decision_id: 1, status: 'proposed', changes: {}, changed: [] }) })
    render(form({}, 'propose_change'))
    expect(box()!.checked).toBe(true)
    expect(await saves(sent)).toEqual({ action: 'buy_machine', inputs: { also_make: true } })
  })
})

describe('WhatChanged', () => {
  const chips = (r: Partial<ActionResult | RejectResult>) => {
    const html = renderToStaticMarkup(<WhatChanged r={{ ok: true, decision_id: 7, ...r } as ActionResult} assumptions={A} onOpen={() => {}} />)
    return { html, chips: [...html.matchAll(/<button class="chip">(.*?)<\/button>/g)].map((m) => m[1].replace(/<[^>]+>/g, '')) }
  }

  it('has a chip for each changed object, old to new, and one for the decision', () => {
    expect(chips({ status: 'applied', changed: [PORK] }).chips).toEqual(['Pork on hand: 3 lb → 8 lb', 'saved as Decision #7'])
  })

  it('shows both changes of a machine bought and used at once', () => {
    const o = (type: ChangedObject['type'], id: string, name: string, key: string, old: string | null, now: string): ChangedObject => ({ type, id, name, values: [{ key, old, new: now }] })
    expect(chips({ status: 'applied', changed: [
      o('machine', 'fold_machine', 'Dumpling machine', 'labor_mode', null, 'machine'), o('station', 'fold', 'Fold', 'labor_mode', null, 'machine'),
      o('supplier', 'frozen', 'Frozen dumpling supplier', 'mode', 'buy', 'make'), o('supplier', 'ingredients', 'Ingredient supplier', 'mode', 'buy', 'make'),
    ] }).chips).toEqual(['Dumpling machine none → bought', 'Fold by hand → by machine', 'Frozen dumpling supplier in use: yes → no',
      'Ingredient supplier in use: no → yes', 'saved as Decision #7'])
  })

  it('says so when nothing changed, and still links the decision', () => {
    for (const [status, words] of [['applied', 'Done. Nothing changed.'], ['proposed', 'until they approve'], ['rejected', 'Turned down']] as const) {
      const r = chips({ status, changed: [] })
      expect(r.html).toContain(words)
      expect(r.chips).toEqual(['saved as Decision #7'])
    }
  })

  it('puts the supplier in use and the new machine in words', () => {
    const switched = (id: string, old: string | null) => oldToNew({ type: 'supplier', id, name: '', values: [{ key: 'mode', old, new: 'buy' }] }, A)
    expect([switched('frozen', 'make'), switched('ingredients', 'make'), switched('frozen', null)]).toEqual(
      ['in use: no → yes', 'in use: yes → no', 'in use: not picked yet → yes'])
    const machine = (type: 'machine' | 'station') => oldToNew({ type, id: '', name: '', values: [{ key: 'labor_mode', old: null, new: 'machine' }] }, A)
    expect([machine('machine'), machine('station')]).toEqual(['none → bought', 'by hand → by machine'])
    expect(oldToNew({ ...PORK, values: [{ key: 'pork_g', old: 4, new: 5 }, { key: 'pork_g', old: null, new: 6 }] }, A)).toBe(
      'pork each: 4 g → 5 g, pork each: not filled in yet → 6 g')
  })

  it('never shows the same number twice for one that did change', () => {
    const moved = (key: string, old: number, now: number) => oldToNew({ ...PORK, values: [{ key, old, new: now }] }, A)
    expect([moved('pork_g', 8.51, 8.54), moved('pork_g', 8.5, 8.54), moved('pork_g', 8.5, 9.24)]).toEqual(
      ['pork each: 8.51 g → 8.54 g', 'pork each: 8.5 g → 8.54 g', 'pork each: 8.5 g → 9.2 g'])
    expect([moved('price', 1.1, 1.104), moved('price', 100.2, 100.4), moved('price', 2, 2)]).toEqual(
      ['price: $1.100 → $1.104', 'price: $100.200 → $100.400', 'price: $2.00 → $2.00'])
  })
})
