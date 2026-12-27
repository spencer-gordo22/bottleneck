// @vitest-environment jsdom
// made-up values only
import { cleanup, render, screen } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { fakeShop } from './fakeShop'
import { NO_SHOCKS } from './shocks'
import type { Assumptions, OptimizeResult } from './types'
import { WhatIf } from './WhatIf'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const plan = { best: 'buy', best_today: 'machine', full_hit_week: 6, headroom_pct: 35 } as OptimizeResult
const html = (p: OptimizeResult | null) => renderToStaticMarkup(
  <WhatIf plan={p} shocks={{ ...NO_SHOCKS, pork: 20 }} config={{}} qty={90} assumptions={{}} />)
const text = (p: OptimizeResult | null) => html(p)
  .replace(/<[^>]+>/g, '|').replace(/\|+/g, '|')

it('says first what the shock does to the cheapest plan', () => {
  expect(text(plan)).toBe('|Switch to: buy frozen.|Full effect in week 6.|Today&#x27;s cheapest plan loses at +35% on all six prices.|Loading the next 16 weeks…|')
})

it('says nothing about it without a shock, or before the plan is in', () => {
  for (const p of [null, { ...plan, full_hit_week: null }]) expect(text(p)).not.toMatch(/Switch|Full effect/)
})

it('says how much stock there is now, not what the shop started with', async () => {
  fakeShop()
  const lb = (value: number) => ({ value, unit: 'lb', kind: 'assumed', source: 'a guess', note: '' })
  const assumptions = { inventory_pork_lbs: lb(9), inventory_flour_lbs: lb(7) } as unknown as Assumptions
  render(<WhatIf plan={null} shocks={NO_SHOCKS} config={{ inventory_pork_lbs: 14 }} qty={90} assumptions={assumptions} />)
  const tip = (await screen.findByText('1 week of stock')).title
  expect(tip).toContain('Pork on hand: 14 lb. Set by a decision.')
  expect(tip).not.toContain('9 lb')
  expect(tip).toContain('Flour on hand: 7 lb. My choice: a guess')
})
