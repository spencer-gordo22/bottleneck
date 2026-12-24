// @vitest-environment jsdom
// the whole page against a made-up server: what you move or type reaches the best plan and its tiles
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { ADDS, fakeShop } from './fakeShop'
import { money, pct } from './format'

let sent: [string, unknown][]
const asked = () => sent.filter(([path]) => path === '/api/optimize').map(([, body]) => body as { shocks: Record<string, number> })
/** the number on a tile, by its label */
const tile = (label: string) => [...document.querySelectorAll('.tile')].find((t) => t.querySelector('.label')?.textContent === label)?.querySelector('button')?.textContent

beforeEach(async () => {
  sent = fakeShop()
  render(<App />)
  await screen.findByText('Best plan: make with a machine. $0.20 a dumpling, 80% margin.')
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('price shock sliders', () => {
  it.each([['Pork', 'pork'], ['Flour', 'flour'], ['Cabbage', 'cabbage'], ['Fuel', 'fuel']] as const)('%s changes the best plan line and the tiles', async (name, key) => {
    fireEvent.change(screen.getByRole('slider', { name: `${name} price change` }), { target: { value: '50' } })
    const cost = 0.2 + ADDS[key]
    await screen.findByText(`Best plan: make with a machine. ${money(cost)} a dumpling, ${pct(1 - cost)} margin.`)
    expect(asked().at(-1)?.shocks).toEqual({ pork: 0, flour: 0, cabbage: 0, fuel: 0, [key]: 50 })
    expect([tile('cost / dumpling'), tile('margin'), tile('profit / day')]).toEqual([money(cost), pct(1 - cost), money((1 - cost) * 100)])
  })
})
