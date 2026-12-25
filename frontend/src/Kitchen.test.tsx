// @vitest-environment jsdom
// made-up values only
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { ASSUMPTIONS, fakeShop } from './fakeShop'
import { Kitchen } from './Kitchen'
import type { Assumptions } from './types'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('opens on a day 5 times as busy as normal, with the slider right under the title', () => {
  const orders = { orders_per_hour: { value: [2, 3], unit: 'orders/hour, list', kind: 'assumed' as const, source: 'made up', note: '' } }
  const html = renderToStaticMarkup(<Kitchen config={{}} assumptions={orders} laborMode="hand" />)
  expect(html).toContain('<strong>5×</strong> normal')
  expect(html).toContain('25 orders') // 5 orders on a normal day
  expect(html).not.toMatch(/<\/h2><p>/)
})

it('offers a new or an experienced folder, by hand only', () => {
  const by = (mode: 'hand' | 'machine') => renderToStaticMarkup(<Kitchen config={{}} assumptions={{}} laborMode={mode} />)
  expect(by('hand')).toMatch(/aria-pressed="true">Experienced<.*aria-pressed="false">New</)
  expect(by('machine')).not.toContain('>New<')
})

it('follows the shop when it buys a machine, unless you picked a way yourself', async () => {
  fakeShop()
  const kitchen = (laborMode: 'hand' | 'machine') => <Kitchen config={{}} assumptions={ASSUMPTIONS as unknown as Assumptions} laborMode={laborMode} />
  const pressed = () => screen.getAllByRole('button', { pressed: true })[0].textContent
  const { rerender } = render(kitchen('hand'))
  expect(pressed()).toBe('Hand')
  rerender(kitchen('machine'))
  expect(pressed()).toBe('Machine')
  fireEvent.click(screen.getByRole('button', { name: 'Hand' }))
  rerender(kitchen('machine'))
  expect(pressed()).toBe('Hand')
  await screen.findByText(/orders/)
})
