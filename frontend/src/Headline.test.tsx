// made-up values only. renders to plain html with react-dom/server: no browser or extra test library
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Headline } from './Headline'
import type { Assumptions, Summary } from './types'

const summary: Summary = {
  ok: true, mode: 'buy', labor_mode: 'hand', make_per_dumpling: 0.3, buy_per_dumpling: 0.42,
  cheaper: 'make', break_even_qty: 60, bottleneck: 'fold', missing: [],
}
const assumptions: Assumptions = {
  qty_per_day: { value: 90, unit: 'dumplings/day', kind: 'assumed', source: 'a made-up guess', note: '' },
}

describe('Headline', () => {
  it('states the finding and both costs with units', () => {
    const html = renderToStaticMarkup(<Headline summary={summary} qty={90} assumptions={assumptions} config={{}} />)
    expect(html).toContain('Above 60 dumplings a day, making your own is cheaper.')
    expect(html).toContain('$0.30 a dumpling')
    expect(html).toContain('$0.42 a dumpling')
    expect(html).toContain("Right now you&#x27;re buying from the supplier.")
  })

  it('shows where numbers come from on hover', () => {
    const html = renderToStaticMarkup(<Headline summary={summary} qty={90} assumptions={assumptions} config={{}} />)
    expect(html).toContain('title="dumplings a day: 90 dumplings a day. Your choice: a made-up guess"')
    expect(html).toMatch(/title="Worked out from: pork in each dumpling, [^"]*latest store prices\."/)
  })

  it('says the buying cost is scaled to your dumpling weight', () => {
    const recipe = { pork_g: 4, cabbage_g: 3, wrapper_g: 2, other_filling_g: 1, buy_dumpling_g: 5 }
    const html = renderToStaticMarkup(<Headline summary={summary} qty={90} assumptions={assumptions} config={recipe} />)
    expect(html).toMatch(/A frozen dumpling weighs <span[^>]*>5 g<\/span> and\s*yours weighs <span[^>]*>10 g<\/span>/)
    expect(renderToStaticMarkup(<Headline summary={summary} qty={90} assumptions={assumptions} config={{}} />)).not.toContain('frozen dumpling weighs')
  })

  it('says what is missing instead of a number', () => {
    const empty = { ...summary, make_per_dumpling: null, buy_per_dumpling: null, cheaper: null, break_even_qty: null,
      missing: ['wage_hr'] }
    const html = renderToStaticMarkup(<Headline summary={empty} qty={null} assumptions={{}} config={{}} />)
    expect(html).toContain('Fill in hourly pay for a folder to see whether making or buying is cheaper.')
    expect(html).toContain('Not worked out yet')
  })
})
