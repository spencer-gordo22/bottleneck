// @vitest-environment jsdom
// made-up values only
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fakeShop } from './fakeShop'
import { History } from './History'
import { NO_SHOCKS } from './shocks'

/** each month's price is this % over the one before */
const moved = (...by: number[]) => () => {
  const values = by.reduce((all, b) => [...all, all[all.length - 1] * (1 + b / 100)], [100])
  return { points: values.map((value, i) => ({ date: `${2030 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}-01`, value })) }
}
let sent: ReturnType<typeof fakeShop>
beforeEach(() => {
  sent = fakeShop({
    '/api/prices/APU0000FD4101': moved(-10, ...Array(18).fill(0), 20), // nearest rank: the 1st and the 19th of 20
    '/api/prices/APU0000701111': moved(1, 2),
    '/api/prices/WPU01130211': moved(60, -40),
    '/api/prices/GASREGW': () => ({ points: ['2030-01-07', '2030-01-14', '2030-01-21', '2030-01-28', '2030-02-04'].map((date) => ({ date, value: 2 })) }), // one whole month
  })
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const lines = () => [...document.querySelectorAll('.histograms p')].map((p) => p.textContent)

it('says for each price how often your change has happened, and if that is rare', async () => {
  render(<History shocks={{ ...NO_SHOCKS, pork: 20, flour: 2, cabbage: -40 }} />)
  await screen.findByText('Pork')
  expect(document.body.textContent).toContain('+50% here is a jump in one month. In the boxes at the top it is a change that lasts.')
  expect(lines()).toEqual([
    'A jump of 20% or more happened in 1 of 20 months: rare.', 'A jump of 2% or more happened in 1 of 2 months: not rare.',
    'A drop of 40% or more happened in 1 of 2 months: not rare.', 'Nothing to draw yet.',
  ])
})

it('at 0 it takes +50% as an example, and asks for the prices only once', async () => {
  const { rerender } = render(<History shocks={NO_SHOCKS} />)
  await screen.findByText('Pork')
  expect(lines().slice(0, 3)).toEqual(['never happened in 20 months', 'never happened in 2 months', 'happened in 1 of 2 months: not rare'].map((end) =>
    `For example, a jump of 50% or more ${end}.`))
  rerender(<History shocks={{ ...NO_SHOCKS, pork: -10 }} />)
  expect(lines()[0]).toBe('A drop of 10% or more happened in 1 of 20 months: not rare.') // the 5th percentile itself
  expect(sent.map(([path]) => path)).toEqual(['APU0000FD4101', 'APU0000701111', 'WPU01130211', 'GASREGW'].map((id) => `/api/prices/${id}`))
})

it('shows on tap which prices, which years and where they are from', async () => {
  render(<History shocks={{ ...NO_SHOCKS, cabbage: -40 }} />)
  await userEvent.click(await screen.findByRole('button', { name: '20 months' }))
  expect(screen.getByRole('note').textContent).toBe('Months from 2030 to 2031. Pork in US stores, a pound.\nhttps://fred.stlouisfed.org/series/APU0000FD4101')
  expect(screen.getByRole('link').getAttribute('href')).toBe('https://fred.stlouisfed.org/series/APU0000FD4101')
  expect(document.querySelector('[title*="WPU01130211"]')!.getAttribute('title')).toMatch(/^Months from 2030 to 2030\. What US farms get for cabbage, not a store price\./)
})

it('writes every percent whole, and no half ones on the axis of a price that hardly moved', async () => {
  vi.unstubAllGlobals()
  const small = moved(0.3, -0.3, 1.6, -1.6)
  fakeShop(Object.fromEntries(['APU0000FD4101', 'APU0000701111', 'WPU01130211', 'GASREGW'].map((id) => [`/api/prices/${id}`, small])))
  render(<History shocks={NO_SHOCKS} />)
  await screen.findByText('Pork')
  const pork = document.querySelector('.histogram')!
  expect(pork.textContent).not.toMatch(/\d\.\d+%|[+−]0%/)
  expect([...pork.querySelectorAll('.axis')].map((t) => t.textContent).filter((t) => t!.includes('%'))).toEqual(['−1%', '0%', '+1%'])
})

it('marks what is rare and your change on the bars, which stay put whatever the change', async () => {
  const { rerender } = render(<History shocks={{ ...NO_SHOCKS, pork: 15 }} />)
  await screen.findByText('Pork')
  const words = () => [...document.querySelectorAll('.histogram')].map((c) => [...c.querySelectorAll('.marker-label')].map((t) => t.textContent))
  const at = () => Number(document.querySelector('.handle[x]')!.getAttribute('x'))
  const bars = () => [...document.querySelectorAll('.histogram')].map((c) => [...c.querySelectorAll('rect.months')].map((r) => r.outerHTML))
  expect(words()).toEqual([['rare under −10%', 'rare over 0%', 'your change +15%'], ['rare under +1%', 'rare over +2%', '← your change 0%'], ['rare under −40%', 'rare over +60%', 'your change 0%']])
  expect(screen.getByRole('img', { name: /^Pork/ }).getAttribute('aria-label')).toBe(
    'Pork, change from one month to the next: 9 in 10 months were between about −10% and 0%, your change is +15%')
  expect([...document.querySelectorAll('.histogram')[0].querySelectorAll('title')].map((t) => t.textContent).filter((t) => !/: 0 /.test(t!))).toEqual(
    ['about −10%: 1 month', 'about 0%: 18 months', 'about +20%: 1 month'])
  const [before, inside] = [bars(), at()]
  expect(before.map((b) => b.length)).toEqual([3, 2, 2])
  rerender(<History shocks={{ ...NO_SHOCKS, pork: 50 }} />) // more than any month
  expect(words()[0]).toContain('your change +50% →')
  expect(at()).toBeGreaterThan(inside)
  expect(at()).toBeLessThan(360)
  expect(bars()).toEqual(before)
})
