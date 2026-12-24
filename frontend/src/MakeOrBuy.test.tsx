// made-up values only. renders to plain html with react-dom/server: no browser or extra test library
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { MakeOrBuy } from './MakeOrBuy'
import { NO_SHOCKS } from './shocks'
import type { Summary } from './types'

it('is a title with what it is about behind it, then the chart', () => {
  const summary: Summary = {
    ok: true, mode: 'buy', labor_mode: 'hand', make_per_dumpling: 0.2, buy_per_dumpling: 0.6, cheaper: 'make', break_even_qty: 40,
    bottleneck: 'fold', missing: [], fold: 'machine', break_even_fold: 'machine',
    hand: { make_per_dumpling: 0.7, cheaper: 'buy', break_even_qty: 120, missing: [] },
  }
  const html = renderToStaticMarkup(<MakeOrBuy summary={summary} qty={100} price={0.5} shocks={NO_SHOCKS} assumptions={{}} config={{ menu_price_per_dumpling: 0.5 }} />)
  expect(html).toMatch(/<h2>Fixed costs vs volume \(Potter ch\. 4\)<\/h2>.*title="What one dumpling costs[^"]*4,800\/hr claim[^"]*">\?</)
  expect(html.match(/<p/g)).toHaveLength(1) // only loading
  expect(html).not.toMatch(/you keep|you lose|on the menu/)
})
