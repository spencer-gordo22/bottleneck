// made-up values only. renders to plain html with react-dom/server: no browser or extra test library
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { NO_SHOCKS } from './shocks'
import type { OptimizeResult } from './types'
import { WhatIf } from './WhatIf'

const plan = { best: 'buy', best_today: 'machine', full_hit_week: 6, headroom_pct: 35 } as OptimizeResult
const html = (p: OptimizeResult | null) => renderToStaticMarkup(
  <WhatIf plan={p} shocks={{ ...NO_SHOCKS, pork: 20 }} config={{}} qty={90} assumptions={{}} />)
const text = (p: OptimizeResult | null) => html(p)
  .replace(/<[^>]+>/g, '|').replace(/\|+/g, '|')

it('says first what the shock does to the best plan', () => {
  expect(text(plan)).toBe('|Switch to: buy frozen.|Full effect in week 6.|Today&#x27;s best plan loses at +35% on all six prices.|Loading the next 16 weeks…|')
})

it('says nothing about it without a shock, or before the plan is in', () => {
  for (const p of [null, { ...plan, full_hit_week: null }]) expect(text(p)).not.toMatch(/Switch|Full effect/)
})
