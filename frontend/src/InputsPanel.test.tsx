// made-up values only. renders to plain html with react-dom/server: no browser or extra test library
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { plan } from './fakeShop'
import { InputsPanel } from './InputsPanel'
import { usable, type Typed } from './plan'
import { NO_SHOCKS } from './shocks'
import type { Assumptions, Config, OptimizeResult } from './types'
import { origin } from './words'

const a = (value: number, unit: string, source: string) => ({ value, unit, kind: 'assumed' as const, source, note: '' })
const assumptions: Assumptions = {
  qty_per_day: a(90, 'dumplings/day', 'a made-up guess'), menu_price_per_dumpling: a(0.8, 'USD/dumpling', 'a made-up menu'),
  folders: a(1, 'count', 'a made-up crew'), open_days_per_year: a(100, 'days/year', 'a made-up calendar'),
}
const html = (typed: Typed = {}, config: Config = {}, p: OptimizeResult | null = null) => renderToStaticMarkup(
  <InputsPanel plan={p} typed={typed} onType={() => {}} shocks={NO_SHOCKS} onShocks={() => {}} assumptions={assumptions} config={config} from={(k) => origin(k, assumptions, config, k in usable(typed))} />)

it('starts each box at the shop’s own number, and says where it comes from, also after you type', () => {
  const boxes = (h: string) => [...h.matchAll(/<input type="number"[^>]* value="([^"]*)"/g)].map((m) => m[1])
  expect(boxes(html())).toEqual(['90', '0.80', '1', '100'])
  expect(html()).toContain('title="menu price per dumpling: $0.80 a dumpling. My choice: a made-up menu">menu price, $<')
  const saved = { menu_price_per_dumpling: 1.5 }
  expect(boxes(html({}, saved))).toEqual(['90', '1.50', '1', '100'])
  expect(html({}, saved)).toContain('title="menu price per dumpling: $1.50 a dumpling. Set by a decision.">menu price, $<')
  const mine = html({ menu_price_per_dumpling: '2', qty_per_day: '' })
  expect(boxes(mine)).toEqual(['', '2', '1', '100'])
  expect(mine).toContain('title="You typed this. The shop&#x27;s own menu price per dumpling: $0.80 a dumpling. My choice: a made-up menu">menu price, $<')
  expect(mine).toContain('title="dumplings a day: 90 dumplings a day.') // cleared: the shop's
  expect(boxes(html({ qty_per_day: '0' }))).toEqual(['0', '0.80', '1', '100']) // still there to fix
})

it('says what the staff costs by hand and how many they can fold, and how many people more than that takes', () => {
  const line = (folders: number, needed: number) =>
    html({}, {}, { ...plan({ qty_per_day: 1500 }), staff: { folders, cost: 0.61, most_per_day: 1225, needed } }).match(/By hand: .*?<\/p>/s)![0].replace(/<[^>]+>/g, '')
  expect(line(2, 2)).toBe('By hand: $0.61 each, up to 1,225 a day.')
  expect(line(1, 2)).toBe('By hand: $0.61 each, up to 1,225 a day. 1,500 a day needs 2.')
  expect(html()).not.toContain('By hand')
  const p = plan({})
  expect(html({}, {}, p)).not.toContain('Mixed:')
  expect(html({}, {}, { ...p, costs: { ...p.costs, mixed: 0.67 } })).toContain('Mixed: $0.67 each.')
})

it('says on each slider where the price at 0% comes from, and that only making needs the extra kitchen', () => {
  expect(html()).toMatch(/title="extra daily cost of making your own[^"]*">Extra kitchen costs</)
  expect(html()).toMatch(/title="cabbage price[^"]*">Cabbage</)
  for (const name of ['Pork', 'Flour', 'Fuel']) expect(html()).toMatch(new RegExp(`title="0% is the latest saved store price\\. Source: https://fred[^"]*">${name}<`))
})
