// made-up values only. renders to plain html with react-dom/server: no browser or extra test library
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { NO_SHOCKS } from './shocks'
import type { OptimizeResult } from './types'
import { WhatIf } from './WhatIf'

const plan = { best: 'buy', best_today: 'machine', full_hit_week: 6, headroom_pct: 35 } as OptimizeResult
const text = (p: OptimizeResult | null) => renderToStaticMarkup(
  <WhatIf plan={p} shocks={{ ...NO_SHOCKS, pork: 20 }} sent={NO_SHOCKS} onChange={() => {}} config={{}} qty={90} assumptions={{}} />)
  .replace(/<[^>]+>/g, '|').replace(/\|+/g, '|')

it('says under the sliders what the shock does to the best plan', () => {
  expect(text(plan)).toContain('|Pork |+20%|Flour |0%|Cabbage |0%|Seasoning |0%|Fuel |0%|Switch to: buy frozen.|Full hit in 6 weeks.|Switch point: +35% on everything.|')
})

it('says nothing about it without a shock, or before the plan is in', () => {
  for (const p of [null, { ...plan, full_hit_week: null }]) expect(text(p)).not.toMatch(/Switch|Full hit/)
})
