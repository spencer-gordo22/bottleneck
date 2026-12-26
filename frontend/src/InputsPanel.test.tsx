// @vitest-environment jsdom
// made-up values only
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it } from 'vitest'
import { plan } from './fakeShop'
import { InputsPanel } from './InputsPanel'
import { usable, type Typed } from './plan'
import { NO_SHOCKS, type ShockPercents } from './shocks'
import type { Assumptions, Config, OptimizeResult } from './types'
import { INGREDIENTS, origin } from './words'

const a = (value: number, unit: string, source: string) => ({ value, unit, kind: 'assumed' as const, source, note: '' })
const assumptions: Assumptions = {
  qty_per_day: a(90, 'dumplings/day', 'a made-up guess'), menu_price_per_dumpling: a(0.8, 'USD/dumpling', 'a made-up menu'),
  folders: a(1, 'count', 'a made-up crew'), open_days_per_year: a(100, 'days/year', 'a made-up calendar'),
}
const html = (typed: Typed = {}, config: Config = {}, p: OptimizeResult | null = null) => renderToStaticMarkup(
  <InputsPanel plan={p} typed={typed} onType={() => {}} shocks={NO_SHOCKS} onShocks={() => {}} assumptions={assumptions} config={config} from={(k) => origin(k, assumptions, config, k in usable(typed))} />)

afterEach(cleanup)
let typed: Typed, shocks: ShockPercents
/** the panel as the page holds it; typed and shocks are what the rest of the page gets */
function Panel() {
  const [t, setT] = useState<Typed>({})
  const [s, setS] = useState(NO_SHOCKS)
  ;[typed, shocks] = [t, s]
  return <InputsPanel plan={null} typed={t} onType={setT} shocks={s} onShocks={setS} assumptions={assumptions} config={{}} from={(k) => k} />
}
const box = (name: string) => screen.getByRole<HTMLInputElement>('spinbutton', { name })
const press = (...names: string[]) => names.reduce((before, name) => before.then(() => userEvent.click(screen.getByRole('button', { name }))), Promise.resolve())
const type = async (name: string, text: string) => {
  await userEvent.clear(box(name))
  await userEvent.type(box(name), text)
}

it('starts each box at the shop’s own number, and says where it comes from, also after you type', () => {
  const boxes = (h: string) => [...h.matchAll(/<input type="number"[^>]* value="([^"]*)"/g)].map((m) => m[1]).slice(0, 4)
  expect(boxes(html())).toEqual(['90', '0.80', '1', '100'])
  expect(html()).toContain('title="Menu price: $0.80 each. My choice: a made-up menu">Menu price<')
  const saved = { menu_price_per_dumpling: 1.5 }
  expect(boxes(html({}, saved))).toEqual(['90', '1.50', '1', '100'])
  expect(html({}, saved)).toContain('title="Menu price: $1.50 each. Set by a decision.">Menu price<')
  const mine = html({ menu_price_per_dumpling: '2' })
  expect(boxes(mine)).toEqual(['90', '2', '1', '100'])
  expect(mine).toContain('title="Menu price: you changed this. Your shop&#x27;s own is $0.80 each. My choice: a made-up menu">Menu price<')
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

it('says on each price where 0% comes from, and that only making needs the extra kitchen', () => {
  expect(html()).toMatch(new RegExp(`title="Kitchen costs[^"]*">${INGREDIENTS.rent_energy}<`))
  expect(html()).toMatch(/title="Cabbage price[^"]*">Cabbage</)
  for (const name of ['Pork', 'Flour', 'Fuel']) expect(html()).toMatch(new RegExp(`title="0% is the latest saved store price\\. Source: https://fred[^"]*">${name}<`))
})

it('steps each box by its own amount, up and down, from wherever it is', async () => {
  render(<Panel />)
  await press('Dumplings a day up', 'Menu price up', 'Staff up', 'Days open down', 'Mixed by hand up', 'Pork price change down')
  expect(typed).toEqual({ qty_per_day: '100', menu_price_per_dumpling: '0.85', folders: '2', open_days_per_year: '99', hand_share: '0.1' })
  expect(shocks).toEqual({ ...NO_SHOCKS, pork: -5 })
  expect(box('Mixed by hand, %').value).toBe('10')
  await press('Menu price up', 'Menu price up', 'Menu price up', 'Menu price up', 'Menu price up', 'Menu price up') // 0.85 + 6 x 0.05 isn't 1.15 to a computer
  expect(typed.menu_price_per_dumpling).toBe('1.15')
  await type('Dumplings a day', '203')
  await press('Dumplings a day up')
  expect(typed.qty_per_day).toBe('213')
  await userEvent.type(box('Dumplings a day'), '{ArrowDown}{ArrowDown}') // the keys do the same
  expect(box('Dumplings a day').value).toBe('193')
})

it('stops the arrows where the numbers stop making sense', async () => {
  render(<Panel />)
  const ends = async (name: string, unit: string, near: string, way: string) => {
    await type(name + unit, near)
    await press(`${name} ${way}`, `${name} ${way}`)
    return box(name + unit).value
  }
  expect(await ends('Dumplings a day', '', '12', 'down')).toBe('1')
  expect(await ends('Menu price', ', $', '0.12', 'down')).toBe('0.05')
  expect(await ends('Staff', '', '2', 'down')).toBe('1')
  expect(await ends('Days open', '', '365', 'up')).toBe('366')
  expect([await ends('Mixed by hand', ', %', '95', 'up'), await ends('Mixed by hand', ', %', '5', 'down')]).toEqual(['100', '0'])
  expect([await ends('Pork price change', ', %', '48', 'up'), await ends('Pork price change', ', %', '-28', 'down')]).toEqual(['50', '-30'])
})

it('keeps a number you are halfway through typing, and holds a percent to its limits', async () => {
  render(<Panel />)
  await type('Pork price change, %', '-')
  expect(shocks.pork).toBe(0) // not a number yet
  await userEvent.type(box('Pork price change, %'), '20')
  expect([box('Pork price change, %').value, shocks.pork]).toEqual(['-20', -20])
  await type('Pork price change, %', '80')
  expect([box('Pork price change, %').value, shocks.pork]).toEqual(['80', 50])
  await userEvent.tab()
  expect(box('Pork price change, %').value).toBe('50') // what's used
  await type('Dumplings a day', '0')
  await userEvent.tab()
  expect([box('Dumplings a day').value, typed.qty_per_day]).toEqual(['0', '0']) // still there to fix: the server says what's wrong
  await userEvent.clear(box('Dumplings a day'))
  expect([box('Dumplings a day').value, typed.qty_per_day]).toEqual(['', undefined])
  await userEvent.tab()
  expect(box('Dumplings a day').value).toBe('90') // left empty: the shop's
})

it('has a reset only where the number is not the shop’s own', async () => {
  render(<Panel />)
  const resets = () => screen.queryAllByRole('button', { name: /^Reset/ }).map((b) => b.getAttribute('aria-label'))
  expect(resets()).toEqual([])
  await press('Menu price up', 'Fuel price change up', 'Staff up', 'Staff down')
  expect(resets()).toEqual(['Reset Menu price', 'Reset All prices', 'Reset Fuel price change'])
  await press('Reset Menu price')
  expect([box('Menu price, $').value, typed.menu_price_per_dumpling, document.activeElement?.getAttribute('aria-label')]).toEqual(['0.80', undefined, 'Menu price down'])
  await press('Reset All prices')
  expect([resets(), shocks]).toEqual([[], NO_SHOCKS])
})

it('moves all six prices together, each from where it is, and sets them alike when you type', async () => {
  render(<Panel />)
  const all = () => [box('All prices, %').value, box('All prices, %').placeholder]
  await press('All prices up')
  expect([all()[0], new Set(Object.values(shocks))]).toEqual(['5', new Set([5])])
  await type('Pork price change, %', '48')
  expect(all()).toEqual(['', 'mixed'])
  await press('All prices up')
  expect(shocks).toEqual({ pork: 50, flour: 10, cabbage: 10, seasoning: 10, gas: 10, rent_energy: 10 })
  await type('All prices, %', '20')
  expect(new Set(Object.values(shocks))).toEqual(new Set([20]))
})
