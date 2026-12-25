// made-up values only. renders to plain html with react-dom/server: no browser or extra test library
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { plan } from './fakeShop'
import { Setup } from './Setup'
import type { Assumptions, OptimizeResult } from './types'
import { LABELS } from './words'

const a = (value: number, kind: string, note = '') => ({ value, unit: 'USD', kind, source: 'made up, read 2030-01-02, https://a.test', note })
const assumptions = {
  setup_buildout: a(9000, 'sourced', 'a made-up note'), setup_permits: a(600, 'my choice'), machine_price: a(400, 'assumed'),
} as unknown as Assumptions
const setup = { items: { setup_permits: 600, setup_buildout: 9000, machine_price: 400 }, total: 10000, roi: 0.3, payback_months: 40, machine: { vs: 'buy' as const, saves_per_day: 12.5, payback_days: 32 } }
const best: OptimizeResult = { ...plan({}), best: 'machine', profit_per_year: 3000, setup }
const html = (p: OptimizeResult | null) => renderToStaticMarkup(<Setup plan={p} assumptions={assumptions} config={{}} from={(k) => `from ${k}`} />)
const text = (p: OptimizeResult | null) => html(p).replace(/<[^>]+>/g, '|').replace(/\|+/g, '|').replace(/&#x27;/g, "'")
const name = (k: string) => LABELS[k][0].toUpperCase() + LABELS[k].slice(1)

it('says what opening costs, what it earns back a year and how long that takes, with how each is worked out', () => {
  expect(text(best)).toContain('|$10,000|to open, once|30%|ROI / year|40 months|payback, 3.3 yr|')
  expect(html(best)).toContain('title="$3,000 profit a year / $10,000 to open.\nfrom qty_per_day\nfrom menu_price_per_dumpling\nfrom open_days_per_year"')
  expect(html(best)).toContain('title="$10,000 to open / $250 profit a month.')
  expect(text({ ...best, setup: { ...setup, payback_months: 9 } })).toContain('|9 months|payback|') // short: no years
})

it('lists the pieces, longest first, each sourced or my choice', () => {
  expect(text(best)).toContain(`|${name('setup_buildout')} |sourced|$9,000|${name('setup_permits')} |my choice|$600|${name('machine_price')} |my choice|$400|`)
  expect(html(best)).toContain('title="from setup_buildout\nNote: a made-up note"')
  expect(text(best)).not.toContain('No folding machine')
  const { machine_price: _, ...items } = setup.items
  expect(text({ ...best, best: 'hand', setup: { ...setup, items } })).toContain('|$600|No folding machine in it: the best plan is to make by hand.|')
})

it('says how soon the machine alone pays back, or that it does not', () => {
  expect(text(best)).toContain('|Machine alone: |$400| / |$12.50 a day saved| vs frozen = |32 days open|.|')
  expect(text({ ...best, setup: { ...setup, machine: { vs: 'buy', saves_per_day: 9000, payback_days: 0.4 } } })).toContain('= |under a day open|.|')
  const dear = { ...setup, machine: { vs: 'hand' as const, saves_per_day: -3, payback_days: null } }
  expect(text({ ...best, setup: dear })).toContain("|Machine alone: |doesn't pay back vs folding by hand|.|")
  expect(html({ ...best, setup: dear })).toContain('it costs $3.00 a day more than folding by hand.')
})

it('at a loss there is no payback', () => {
  const loss = { ...best, profit_per_year: -500, setup: { ...setup, roi: -0.05, payback_months: null } }
  expect(text(loss)).toContain('|−5%|ROI / year|never|payback|')
  expect(html(loss)).toContain('title="A year loses $500, so nothing pays it back.')
  expect(text(loss)).toContain('A leased shop pays far more. Buildout')
  expect(html({ ...loss, profit_per_year: 0 })).toContain('title="A year earns nothing, so')
})

it('says what the profit leaves out, and that buying counts no rent', () => {
  expect(text(best)).toContain('and counts only |$5 a day| for rent and energy. A leased shop pays far more, so the real payback is longer, or never comes. Buildout is a national median from 2018. The machine\'s speed is the vendor\'s claim, for 14–18 g dumplings, smaller than ours.')
  const dearer = { ...plan({ shocks: { rent_energy: 50 } }), setup } // 0.05 + 0.06, 100 a day
  expect(text(dearer)).toContain('and counts only |$11 a day| for rent and energy.')
  expect(html(dearer)).toContain('from rent_energy_per_day\nWith +50% on it, set at the top."')
  expect(text({ ...best, best: 'buy' })).toContain('and counts no rent. A leased shop')
})

it('waits for the numbers it needs', () => {
  expect(text(null)).toBe("|Setup cost and ROI|This shows once there's a best plan.|")
  expect(text({ ...best, setup: null })).toBe('|Setup cost and ROI|Fill in what opening the shop costs first.|')
})
