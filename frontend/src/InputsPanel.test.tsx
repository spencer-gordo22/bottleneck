// @vitest-environment jsdom
// made-up values only
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it } from 'vitest'
import { plan } from './fakeShop'
import { InputsPanel } from './InputsPanel'
import { planRequest, usable, type Typed } from './plan'
import { NO_SHOCKS, type ShockPercents } from './shocks'
import type { Assumptions, Config, OptimizeResult } from './types'
import { INGREDIENTS, origin } from './words'

const a = (value: number, unit: string, source: string) => ({ value, unit, kind: 'assumed' as const, source, note: '' })
const assumptions: Assumptions = {
  qty_per_day: a(90, 'dumplings/day', 'a made-up guess'), menu_price_per_dumpling: a(0.8, 'USD/dumpling', 'a made-up menu'),
  folders: a(1, 'count', 'a made-up crew'), open_days_per_year: a(100, 'days/year', 'a made-up calendar'),
  machine_price: a(500, 'USD', 'a made-up tag'), machine_rate_per_hr: { ...a(60, 'dumplings/hr', 'a made-up maker'), kind: 'sourced' },
  operator_min_shift_hours: a(0, 'hours/shift', 'a made-up deal'), min_shift_hours: a(3, 'hours/shift', 'a made-up law'),
  fold_rate_per_hr: a(51, 'dumplings/hr', 'a made-up watch'), folder_day_swing: a(0.1, 'fraction', 'a made-up mood'),
}
const html = (typed: Typed = {}, config: Config = {}, p: OptimizeResult | null = null, error: string | null = null) => renderToStaticMarkup(
  <InputsPanel plan={p} error={error} typed={typed} onType={() => {}} shocks={NO_SHOCKS} onShocks={() => {}} assumptions={assumptions} config={config} from={(k) => origin(k, assumptions, config, k in usable(typed))} />)

afterEach(cleanup)
let typed: Typed, shocks: ShockPercents
/** the panel as the page holds it; typed and shocks are what the rest of the page gets */
function Panel({ own = {}, plan = null }: { own?: Assumptions; plan?: OptimizeResult | null }) {
  const [t, setT] = useState<Typed>({})
  const [s, setS] = useState(NO_SHOCKS)
  ;[typed, shocks] = [t, s]
  return <InputsPanel plan={plan} error={null} typed={t} onType={setT} shocks={s} onShocks={setS} assumptions={{ ...assumptions, ...own }} config={{}} from={(k) => k} />
}
const box = (name: string) => screen.getByRole<HTMLInputElement>('spinbutton', { name })
const press = (...names: string[]) => names.reduce((before, name) => before.then(() => userEvent.click(screen.getByRole('button', { name }))), Promise.resolve())
const type = async (name: string, text: string) => {
  await userEvent.clear(box(name))
  await userEvent.type(box(name), text)
}

it('starts each box at the shop’s own number, and says where it comes from, also after you type', () => {
  const boxes = (h: string) => [...h.matchAll(/<input [^>]*role="spinbutton"[^>]* value="([^"]*)"/g)].map((m) => m[1]).slice(0, 4)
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

it('says how many the staff can fold, and how many people more than that takes', () => {
  const line = (folders: number, needed: number) =>
    html({}, {}, { ...plan({ qty_per_day: 1500 }), staff: { folders, cost: 0.61, most_per_day: 1225, needed } }).match(/<p class="muted wide".*?<\/p>/s)![0].replace(/<[^>]+>/g, '')
  expect(line(1, 1)).toBe('One person can fold up to 1,225 a day.')
  expect(line(2, 2)).toBe('2 people can fold up to 1,225 a day.')
  expect(line(1, 2)).toBe('One person can fold up to 1,225 a day. 1,500 a day needs 2.')
  expect(html()).not.toContain('can fold')
  const tip = html({}, {}, plan({})).match(/title="(Prep and folding[^"]*)"/)![1]
  expect(tip.split('\n').slice(1).map((s) => s.split(':')[0])).toEqual(['People folding', 'Longest shift', 'Folding speed', 'Prep cleanup', 'Mixing dough', 'Mixing filling', 'Mix size', 'Bad dumplings by hand'])
})

it('says on each price where 0% comes from, and that only making needs the extra kitchen', () => {
  expect(html()).toMatch(new RegExp(`title="Kitchen costs[^"]*">${INGREDIENTS.rent_energy}<`))
  expect(html()).toMatch(/title="Cabbage price[^"]*">Cabbage</)
  for (const [name, place] of [['Pork', 'national'], ['Flour', 'national'], ['Fuel', 'Los Angeles']]) {
    expect(html()).toMatch(new RegExp(`title="0% is the latest saved ${place} store price\\. Source: https://fred[^"]*">${name}<`))
  }
})

it('steps each box by its own amount, up and down, from wherever it is', async () => {
  render(<Panel />)
  await press('Dumplings a day up', 'Menu price up', 'Staff up', 'Days open down', 'Share by hand up', 'Pork price change down')
  expect(typed).toEqual({ qty_per_day: '100', menu_price_per_dumpling: '0.85', folders: '2', open_days_per_year: '99', hand_share: '0.1' })
  expect(shocks).toEqual({ ...NO_SHOCKS, pork: -5 })
  expect(box('Share by hand, percent').value).toBe('10')
  await press('Menu price up', 'Menu price up', 'Menu price up', 'Menu price up', 'Menu price up', 'Menu price up') // 0.85 + 6 x 0.05 isn't 1.15 to a computer
  expect(typed.menu_price_per_dumpling).toBe('1.15')
  await type('Dumplings a day', '203')
  await press('Dumplings a day up')
  expect(typed.qty_per_day).toBe('213')
  await userEvent.type(box('Dumplings a day'), '{ArrowDown}{ArrowDown}') // the keys do the same
  expect(box('Dumplings a day').value).toBe('193')
})

it('takes the bad dumplings of each way in percent, half of them at most, and says what they are', async () => {
  render(<Panel />)
  expect([box('Bad dumplings, by hand, percent').value, box('Bad dumplings, by machine, percent').value]).toEqual(['0', '0'])
  await press('Bad dumplings, by hand up')
  await type('Bad dumplings, by machine, percent', '70')
  expect(typed).toEqual({ hand_scrap_pct: '0.01', machine_scrap_pct: '0.5' })
  expect(planRequest(typed).config).toEqual({ hand_scrap_pct: 0.01, machine_scrap_pct: 0.5 })
  screen.getByText("Dumplings that tear or come out wrong. You pay for them but can't sell them. Time per step, stock and Slowest step don't count them.")
  await press('Reset Bad dumplings, by machine')
  expect(typed.machine_scrap_pct).toBeUndefined()
})

it('says under the boxes why a number can’t be used', () => {
  expect(html({}, {}, null, 'fill in the wage')).toContain("Couldn&#x27;t work out the cheapest plan. fill in the wage")
  expect(html()).not.toContain('role="alert"')
})

it('shows a big number with commas, but never touches what you are typing', async () => {
  render(<Panel own={{ machine_price: a(4321, 'USD', 'a made-up tag') }} />)
  const price = () => box('Machine price, dollars')
  expect([price().value, price().getAttribute('aria-valuenow')]).toEqual(['4,321', '4321'])
  await type('Machine price, dollars', '12345.6')
  expect([price().value, typed.machine_price]).toEqual(['12345.6', '12345.6'])
  expect(screen.getByRole('button', { name: 'Reset Machine price' }).title).toBe('Back to $4,321')
  await userEvent.tab()
  expect([price().value, price().getAttribute('aria-valuenow')]).toEqual(['12,345.6', '12345.6'])
  await userEvent.type(price(), '{ArrowUp}')
  expect([price().value, typed.machine_price]).toEqual(['12,446', '12446'])
  await userEvent.type(price(), '7') // after the 6, commas still there
  expect([price().value, typed.machine_price]).toEqual(['12,4467', '124467'])
  await press('Reset Machine price')
  expect([price().value, typed.machine_price]).toEqual(['4,321', undefined])
})

it('takes a number pasted with a $ and commas, and leaves out what isn’t a number', async () => {
  render(<Panel />)
  const price = box('Machine price, dollars')
  const paste = async (text: string) => {
    await userEvent.clear(price)
    await userEvent.paste(text)
    return [price.value, typed.machine_price]
  }
  expect(await paste('$2,000.50')).toEqual(['$2,000.50', '2000.50'])
  for (const text of ['abc', '1e', 'Infinity', '0x10']) expect(await paste(text)).toEqual([text, undefined])
  await userEvent.tab()
  expect(price.value).toBe('500') // the shop's own is what was used
  await type('Machine price, dollars', '2000x')
  expect([price.value, typed.machine_price]).toEqual(['2000x', '2000'])
  await userEvent.tab()
  expect(price.value).toBe('2,000')
})

it('reads 1,10 as 1.10 where there are cents, and as 110 where there are none', async () => {
  render(<Panel />)
  await type('Menu price, dollars', '1,10')
  expect(typed.menu_price_per_dumpling).toBe('1.10')
  await type('Machine price, dollars', '4,41')
  expect(typed.machine_price).toBe('441')
})

it('gives a phone keys with a minus only where a number can go under 0', () => {
  render(<Panel />)
  const keys = (name: string) => [box(name).type, box(name).inputMode, box(name).getAttribute('aria-valuemin')]
  expect(keys('Menu price, dollars')).toEqual(['text', 'decimal', '0.05'])
  expect(keys('Pork price change, percent')).toEqual(['number', '', '-30'])
})

it('says under the speed what the listings say, and how slow another plan needs', () => {
  const speeds = { machine_rate_per_hr: a(3000, 'dumplings/hr', 'a made-up maker'), machine_slowest_rate_per_hr: a(1100, 'dumplings/hr', 'a made-up shop') }
  render(<Panel own={speeds} plan={plan({})} />)
  expect(screen.getByRole('button', { name: /^Speed / }).title).toBe("machine_rate_per_hr\nListings say 1,100 to 3,000 an hour; we use Wenming's 3,000. Frozen only wins under 32 an hour, so even the slowest listing wins easily.")
})

it('stops the arrows where the numbers stop making sense', async () => {
  render(<Panel />)
  const ends = async (name: string, unit: string, near: string, way: string) => {
    await type(name + unit, near)
    await press(`${name} ${way}`, `${name} ${way}`)
    return box(name + unit).value
  }
  expect(await ends('Dumplings a day', '', '12', 'down')).toBe('1')
  expect(await ends('Menu price', ', dollars', '0.12', 'down')).toBe('0.05')
  expect(await ends('Staff', '', '2', 'down')).toBe('1')
  expect(await ends('Days open', '', '365', 'up')).toBe('366')
  expect([await ends('Share by hand', ', percent', '95', 'up'), await ends('Share by hand', ', percent', '5', 'down')]).toEqual(['100', '0'])
  expect([await ends('Pork price change', ', percent', '48', 'up'), await ends('Pork price change', ', percent', '-28', 'down')]).toEqual(['50', '-30'])
})

it('calls All prices mixed only while they differ', async () => {
  render(<Panel />)
  await press('All prices up')
  await userEvent.clear(box('All prices, percent'))
  expect(box('All prices, percent').placeholder).toBe('0') // cleared, so all six are 0 again
  await press('Pork price change up')
  expect(box('All prices, percent').placeholder).toBe('mixed')
})

it('keeps a number you are halfway through typing, and holds a percent to its limits', async () => {
  render(<Panel />)
  await type('Pork price change, percent', '-')
  expect(shocks.pork).toBe(0) // not a number yet
  await userEvent.type(box('Pork price change, percent'), '20')
  expect([box('Pork price change, percent').value, shocks.pork]).toEqual(['-20', -20])
  await type('Pork price change, percent', '80')
  expect([box('Pork price change, percent').value, shocks.pork]).toEqual(['80', 50])
  await userEvent.tab()
  expect(box('Pork price change, percent').value).toBe('50') // what's used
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
  expect([box('Menu price, dollars').value, typed.menu_price_per_dumpling, document.activeElement?.getAttribute('aria-label')]).toEqual(['0.80', undefined, 'Menu price down'])
  await press('Reset All prices')
  expect([resets(), shocks]).toEqual([[], NO_SHOCKS])
})

it('moves all six prices together, each from where it is, and sets them alike when you type', async () => {
  render(<Panel />)
  const all = () => [box('All prices, percent').value, box('All prices, percent').placeholder]
  await press('All prices up')
  expect([all()[0], new Set(Object.values(shocks))]).toEqual(['5', new Set([5])])
  await type('Pork price change, percent', '48')
  expect(all()).toEqual(['', 'mixed'])
  await press('All prices up')
  expect(shocks).toEqual({ pork: 50, flour: 10, cabbage: 10, seasoning: 10, gas: 10, rent_energy: 10 })
  await type('All prices, percent', '20')
  expect(new Set(Object.values(shocks))).toEqual(new Set([20]))
})

it('tries another machine: its price, its speed and how its operator is paid, each with where it stands', async () => {
  render(<Panel />)
  const tags = () => ['Price', 'Speed', 'Operator pay'].map((name) => screen.getByRole('button', { name: new RegExp(`^${name} `) }).querySelector('.tag')!.textContent)
  const pressed = () => within(screen.getByRole('group', { name: 'Operator pay' })).getAllByRole('button', { pressed: true }).map((b) => b.textContent)
  expect([tags(), pressed()]).toEqual([['my choice', 'sourced', 'my choice'], ['by the minute']])
  await press('Machine price up', 'Machine speed down', '3-hour minimum') // a folder's shortest shift
  expect(typed).toEqual({ machine_price: '600', machine_rate_per_hr: '1', operator_min_shift_hours: '3' })
  expect([tags(), pressed()]).toEqual([['my choice', 'my choice', 'my choice'], ['3-hour minimum']])
  await press('Reset Machine speed', 'by the minute')
  expect([typed.machine_rate_per_hr, typed.operator_min_shift_hours, tags()[1], pressed()]).toEqual([undefined, undefined, 'sourced', ['by the minute']])
})

it('gives the folder a bad or a good day: slower or faster by the share in the assumptions, and Normal is the shop’s own', async () => {
  render(<Panel />)
  const day = () => {
    const group = within(screen.getByRole('group', { name: 'Folder\'s day' }))
    return [group.getByRole('button', { pressed: true }).textContent, group.getByText(/per hour$/).textContent, typed.fold_rate_per_hr]
  }
  expect(day()).toEqual(['Normal', '51 per hour', undefined])
  await press('Bad') // 51 x 0.9 = 45.9: whole dumplings
  expect(day()).toEqual(['Bad', '46 per hour', '46'])
  await press('Good')
  expect(day()).toEqual(['Good', '56 per hour', '56'])
  await press('Normal')
  expect(day()).toEqual(['Normal', '51 per hour', undefined])
  expect(screen.getByRole('button', { name: /^Folder's day my choice$/ }).title).toMatch(/^People have good and bad days\..*\nfolder_day_swing\nfold_rate_per_hr$/)
})
