// made-up values only. renders to plain html with react-dom/server: no browser or extra test library
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { plan } from './fakeShop'
import { Setup } from './Setup'
import type { Assumptions, Config, OptimizeResult } from './types'
import { INSTEAD } from './words'

const a = (value: number, kind: string, note = '') => ({ value, unit: 'USD', kind, source: 'made up, read 2030-01-02, https://a.test', note })
const assumptions = {
  setup_buildout: a(9000, 'sourced', 'a made-up note'), setup_permits: a(600, 'my choice'), setup_buildout_lean: a(3000, 'sourced', 'a made-up low one'), setup_permits_lean: a(100, 'sourced'), machine_price: a(400, 'assumed'), machine_listing_price: a(200, 'sourced'), machine_duty_pct: a(0.5, 'sourced'), machine_freight: a(100, 'sourced'), shop_lease_per_month: a(700, 'sourced'), open_days_per_year: a(300, 'sourced'), steamer_price: a(250, 'sourced', 'a made-up steamer'),
} as unknown as Assumptions
const setup = { items: { setup_permits: 600, setup_buildout: 9000, machine_price: 400 }, total: 10000, payback_months: 40,
  lean: { items: { setup_permits: 100, setup_buildout: 3000, machine_price: 400 }, total: 3500, payback_months: 14 }, machine: { vs: 'buy' as const, saves_per_day: 12.5, payback_days: 32 } }
// 40 a day leaves 10 after the rent and the worker: 250 a month, of 300 days a year
const best: OptimizeResult = { ...plan({}), best: 'machine', profit_per_day: 40, cover: { qty: 75, lease_per_day: 20, worker_per_day: 10 }, setup }
const html = (p: OptimizeResult | null) => renderToStaticMarkup(<Setup plan={p} assumptions={assumptions} config={{}} from={(k) => `from ${k}`} />)
const text = (p: OptimizeResult | null) => html(p).replace(/<[^>]+>/g, '|').replace(/\|+/g, '|').replace(/&#x27;/g, "'")

it('says what opening costs and how long that takes to pay back, with the lean shop beside it and how each is worked out', () => {
  expect(text(best)).toContain('|$10k|to open|(lean: $3,500)|about 3 years|to pay back|(lean: about 14 months)|')
  expect(html(best)).toContain('title="$10,000: the usual price of each piece below, added up.\nLean, the low price of each: $3,500."')
  expect(html(best)).toContain('title="$40.00 profit a day − $20.00 rent − $10.00 for one front worker = $10.00 a day.\n$10.00 x 300 days open / 12 = $250 a month.\n' +
    '$10,000 to open / $250 a month = 40 months.\nLean: 14 months.\nfrom qty_per_day\nfrom menu_price_per_dumpling\nfrom open_days_per_year\nfrom shop_lease_per_month\nfrom wage_hr\nfrom orders_per_hour"')
})

it('says the unit once, and leaves out a lean payback that reads the same', () => {
  const waits = (payback_months: number, low: number) => text({ ...best, setup: { ...setup, payback_months, lean: { ...setup.lean, payback_months: low } } }).split('(lean: $3,500)|')[1].split('|Building work')[0]
  expect(waits(55, 29)).toBe('about 5 years|to pay back|(lean: about 2)')
  expect(waits(14, 9)).toBe('about 14 months|to pay back|(lean: about 9)')
  expect(waits(14, 1)).toBe('about 14 months|to pay back|(lean: about 1 month)')
  expect(waits(38, 34)).toBe('about 3 years|to pay back')
  expect(waits(0.3, 0.1)).toBe('under a month|to pay back')
  expect(waits(240, 100)).toBe('about 20 years|to pay back|(lean: about 8)')
  expect(waits(240.1, 100)).toBe('Never at this volume|payback|it would take over 20 years') // the tap still has the sum
})

it('lists the pieces, longest first, each sourced or my choice', () => {
  expect(text(best)).toContain('|Building work (lean $3,000) |sourced|$9,000|Permits and licenses (lean $100) |my choice|$600|Machine price |my choice|$400|')
  expect(html(best)).toContain('title="from setup_buildout\nNote: a made-up note\nfrom setup_buildout_lean\nNote: a made-up low one"')
  expect(text(best)).not.toContain('No folding machine')
  const { machine_price: _, ...items } = setup.items
  expect(text({ ...best, best: 'hand', setup: { ...setup, items } })).toContain("|$600|No folding machine here: the cheapest plan doesn't use one.|")
})

it('has a row for the steamers after the first', () => {
  const more = (steamer_price: number) => ({ ...best, setup: { ...setup, items: { ...setup.items, steamer_price }, lean: { ...setup.lean, items: { ...setup.lean.items, steamer_price } } } })
  expect(text(best)).not.toContain('steamer')
  expect(text(more(250))).toContain('|Extra steamer |sourced|$250|')
  expect(text(more(500))).toContain('|Extra steamers |sourced|$500|')
  expect(html(more(500))).toContain('title="from steamer_price\nNote: a made-up steamer"')
})

it('calls a price you changed my choice, also when it was sourced', () => {
  const items = { machine_price: 400, steamer_price: 500 } // two more steamers, so twice the price of one
  const tags = (config: { machine_price?: number }) => renderToStaticMarkup(<Setup plan={{ ...best, setup: { ...setup, items: { ...items, ...config } } }} config={config} from={(k) => k}
    assumptions={{ ...assumptions, machine_price: a(400, 'sourced') } as unknown as Assumptions} />).replace(/<[^>]+>/g, '|').replace(/\|+/g, '|')
  expect(tags({})).toContain('|Extra steamers |sourced|$500|Machine price |sourced|$400|')
  expect(tags({ machine_price: 450 })).toContain('|Extra steamers |sourced|$500|Machine price |my choice|$450|')
})

it('says what the machine\'s price is made of, unless you set the price yourself', () => {
  expect(text(best)).toContain('|Machine price: |$200| in China + |$100| duty + |$100| shipping.|')
  const typed = renderToStaticMarkup(<Setup plan={best} assumptions={assumptions} config={{ machine_price: 900 }} from={(k) => k} />)
  expect(typed).not.toContain('in China')
})

it('says under the price how sure the duty and the speed are', () => {
  const speeds = { machine_duty_pct: { ...a(0.125, 'sourced', 'as a toy; could be less'), unit: 'fraction' }, machine_rate_per_hr: a(3000, 'sourced'), machine_slowest_rate_per_hr: a(1100, 'sourced') }
  const show = (p: OptimizeResult, config: Config = {}) => renderToStaticMarkup(<Setup plan={p} assumptions={{ ...assumptions, ...speeds, machine_price: a(325, 'assumed') } as unknown as Assumptions} config={config} from={(k) => `from ${k}`} />).replace(/<[^>]+>/g, '|').replace(/\|+/g, '|').replace(/&#x27;/g, "'")
  expect(show(best)).toContain('| shipping. Duty: 12.5% as a toy; could be less.|Machine speed|: ' +
    "listings say 1,100 to 3,000 an hour; we use Wenming's 3,000. Frozen only wins under 32 an hour, so even the slowest listing wins easily.|")
  const mine = show(best, { machine_price: 900, machine_rate_per_hr: 2000 }) // a price of your own has no duty in it, but the machine still has a speed
  expect(mine).not.toContain('Duty:')
  expect(mine).toContain('|Machine speed|: listings say 1,100 to 3,000 an hour; you set 2,000. Frozen')
  const { machine_price: _, ...items } = setup.items
  expect(show({ ...best, best: 'hand', setup: { ...setup, items } })).not.toMatch(/Duty:|Machine speed/) // no machine to open with
})

it('says how soon the machine pays for itself, or that it does not, and why', () => {
  expect(text(best)).toContain('|The machine pays for itself in |about 32 days|.|')
  expect(html(best)).toContain(`title="$400 / $12.50 saved on each open day, against ${INSTEAD.buy}, at 100 dumplings a day.\nIt really pays back a little sooner: its cost has a share of its price in it already.\nfrom machine_price\nfrom machine_rate_per_hr"`)
  expect(text({ ...best, setup: { ...setup, machine: { ...setup.machine, payback_days: 1.2 } } })).toContain('|about 1 day|')
  expect(text({ ...best, setup: { ...setup, machine: { vs: 'buy', saves_per_day: 9000, payback_days: 0.4 } } })).toContain('itself in |under a day|.|')
  const dear = { ...setup, machine: { vs: 'hand' as const, saves_per_day: -3, payback_days: null } }
  expect(text({ ...best, setup: dear })).toContain("|The machine doesn't pay for itself.|")
  expect(html({ ...best, setup: dear })).toContain(`it costs $3.00 a day more than ${INSTEAD.hand}.`)
})

it('never pays back while the profit is under the rent and a front worker, and says how many a day would cover them', () => {
  const never = (p: Partial<OptimizeResult>) => ({ ...best, setup: { ...setup, payback_months: null, lean: { ...setup.lean, payback_months: null } }, ...p })
  const short = (qty: number | null) => text(never({ profit_per_day: 29, qty_per_day: 1000, cover: { ...best.cover!, qty } }))
  expect(short(1234)).toContain("|(lean: $3,500)|Never at this volume|payback|At 1,000 a day, dumpling profit doesn't cover rent and a front worker. You need about 1,234 a day.|Building work")
  expect(short(null)).toContain("rent and a front worker. No volume does at this price.|")
  expect(html(never({ profit_per_day: 29 }))).toContain('title="$29.00 profit a day − $20.00 rent − $10.00 for one front worker = −$1.00 a day, so nothing pays it back.\nfrom qty_per_day\n')
  for (const profit_per_day of [0, -5]) expect(text(never({ profit_per_day }))).toContain("|Never at this volume|payback|doesn't even cover its own costs|")
  expect(html(never({ profit_per_day: -5 }))).toContain('title="−$5.00 profit a day − $20.00 rent − $10.00 for one front worker = −$35.00 a day, so')
  expect(text(never({ cover: null }))).toContain("|Not known|payback|needs the shop's rent and opening hours|")
  expect(html(never({ cover: null }))).toMatch(/title="It&#x27;s worked out after rent and one front worker\.\nfrom qty_per_day\n[^"]*from orders_per_hour"/)
})

it('says what the profit leaves out and the payback does not, and shows the lease as paid either way', () => {
  for (const way of ['machine', 'buy'] as const) {
    expect(text({ ...best, best: way })).toContain("Dumpling profit is before shop rent and front staff. The shop's payback is after rent and one front worker. " +
      'Full shop lease: |$700 a month|, paid either way. No cost per dumpling includes it. Building work and equipment: 2018 survey, adjusted for inflation to November 2026.|')
  }
  expect(html(best)).toContain('title="from shop_lease_per_month"')
})

it('waits for the numbers it needs', () => {
  expect(text(null)).toBe("|Setup cost|This shows once there's a cheapest plan.|")
  expect(text({ ...best, setup: null })).toBe('|Setup cost|Fill in what opening the shop costs first.|')
})
