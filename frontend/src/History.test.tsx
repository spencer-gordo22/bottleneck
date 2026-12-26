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

it('says for each price how often your shock has happened, and if that is a tail', async () => {
  render(<History shocks={{ ...NO_SHOCKS, pork: 20, flour: 2, cabbage: -40 }} />)
  await screen.findByText('Pork')
  expect(document.body.textContent).toContain('+50% here is a jump in one month. On your sliders it is a change that lasts.')
  expect(lines()).toEqual([
    'A +20% move in one month has happened in 1 of 20 months: a tail.', 'A +2% move in one month has happened in 1 of 2 months: inside the usual range.',
    'A −40% move in one month has happened in 1 of 2 months: inside the usual range.', 'Nothing to draw yet.',
  ])
})

it('at 0 it takes the most the slider can do, and asks for the prices only once', async () => {
  const { rerender } = render(<History shocks={NO_SHOCKS} />)
  await screen.findByText('Pork')
  expect(lines().slice(0, 3)).toEqual([[0, 20, 'a tail'], [0, 2, 'a tail'], [1, 2, 'inside the usual range']].map(([x, n, is]) =>
    `A +50% move in one month (the most you can set) has happened in ${x} of ${n} months: ${is}.`))
  rerender(<History shocks={{ ...NO_SHOCKS, pork: -10 }} />)
  expect(lines()[0]).toBe('A −10% move in one month has happened in 1 of 20 months: inside the usual range.') // the 5th percentile itself
  expect(sent.map(([path]) => path)).toEqual(['APU0000FD4101', 'APU0000701111', 'WPU01130211', 'GASREGW'].map((id) => `/api/prices/${id}`))
})

it('shows on tap which prices, which years and where they are from', async () => {
  render(<History shocks={{ ...NO_SHOCKS, cabbage: -40 }} />)
  await userEvent.click(await screen.findByRole('button', { name: '0 of 20 months' }))
  expect(screen.getByRole('note').textContent).toBe('Months when the price rose at least 50% from the month before, 2030 to 2031. Pork in US stores, a pound.\nhttps://fred.stlouisfed.org/series/APU0000FD4101')
  expect(screen.getByRole('link').getAttribute('href')).toBe('https://fred.stlouisfed.org/series/APU0000FD4101')
  expect(document.querySelector('[title*="WPU01130211"]')!.getAttribute('title')).toMatch(/ fell at least 40% .* An index of what US farms get for cabbage/)
})

it('marks both tails and your shock on the bars, which stay put whatever the shock', async () => {
  const { rerender } = render(<History shocks={{ ...NO_SHOCKS, pork: 15 }} />)
  await screen.findByText('Pork')
  const words = () => [...document.querySelectorAll('.histogram')].map((c) => [...c.querySelectorAll('.marker-label')].map((t) => t.textContent))
  const at = () => Number(document.querySelector('.handle[x]')!.getAttribute('x'))
  const bars = () => [...document.querySelectorAll('.histogram')].map((c) => [...c.querySelectorAll('rect.months')].map((r) => r.outerHTML))
  expect(words()).toEqual([['tail −10%', 'tail 0%', 'your shock +15%'], ['tail +1%', 'tail +2%', '← your shock 0%'], ['tail −40%', 'tail +60%', 'your shock 0%']])
  expect(screen.getByRole('img', { name: /^Pork/ }).getAttribute('aria-label')).toBe(
    'Pork, change from one month to the next: 9 in 10 months were between −10% and 0%, your shock is +15%')
  expect([...document.querySelectorAll('.histogram')[0].querySelectorAll('title')].map((t) => t.textContent).filter((t) => !/: 0 /.test(t!))).toEqual(
    ['−10.5% to −9.5%: 1 month', '−0.5% to +0.5%: 18 months', '+19.5% to +20.5%: 1 month'])
  const [before, inside] = [bars(), at()]
  expect(before.map((b) => b.length)).toEqual([3, 2, 2])
  rerender(<History shocks={{ ...NO_SHOCKS, pork: 50 }} />) // more than any month
  expect(words()[0]).toContain('your shock +50% →')
  expect(at()).toBeGreaterThan(inside)
  expect(at()).toBeLessThan(360)
  expect(bars()).toEqual(before)
})
