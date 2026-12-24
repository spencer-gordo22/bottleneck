// made-up values only. renders to plain html with react-dom/server: no browser or extra test library
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Headline } from './Headline'
import type { Assumptions, Config, Summary } from './types'

const summary: Summary = {
  ok: true, mode: 'buy', labor_mode: 'hand', make_per_dumpling: 0.3, buy_per_dumpling: 0.42,
  cheaper: 'make', break_even_qty: 60, bottleneck: 'fold', missing: [], fold: 'hand', break_even_fold: 'hand',
  hand: { make_per_dumpling: 0.3, cheaper: 'make', break_even_qty: 60, missing: [] },
}
const assumptions: Assumptions = {
  qty_per_day: { value: 90, unit: 'dumplings/day', kind: 'assumed', source: 'a made-up guess', note: '' },
}

const html = (s: Summary, config: Config = {}) => renderToStaticMarkup(<Headline summary={s} qty={90} assumptions={assumptions} config={config} />)
const text = (s: Summary, config: Config = {}) => html(s, config).replace(/<[^>]+>/g, '|').replace(/\|+/g, '|')
const machine: Summary = { ...summary, fold: 'machine', break_even_fold: 'machine', make_per_dumpling: 0.2, break_even_qty: 40,
  hand: { make_per_dumpling: 0.5, cheaper: 'buy', break_even_qty: 120, missing: [] } }

describe('Headline', () => {
  it('is the question, two short lines, two cost cards and one small line', () => {
    expect(text(machine, { menu_price_per_dumpling: 0.8 })).toBe('|Should you make your own dumplings or buy them frozen?' +
      '|Machine wins above 40 a day.|By hand, buying wins until 120.' +
      '|Making your own by machine costs|$0.20 a dumpling|keep $0.60 a dumpling, $54 a day|$0.50| if you fold by hand' + // 0.80 - 0.20, x 90
      '|Buying from the supplier costs|$0.42 a dumpling|keep $0.38 a dumpling, $34 a day' + // 0.80 - 0.42, x 90
      '|Machine numbers assume the vendor&#x27;s 4,800/hr claim.|')
    expect(text(summary)).not.toMatch(/machine|vendor|if you fold by hand/i) // by hand is the cheaper way
  })

  it('says when you lose on each one, and asks for a missing menu price', () => {
    expect(text(machine, { menu_price_per_dumpling: 0.3 })).toContain('|lose $0.12 a dumpling, $11 a day|')
    expect(text(machine)).toContain('|Fill in menu price per dumpling to see what you keep on each one. Machine numbers')
    expect(text({ ...machine, buy_per_dumpling: null }, { menu_price_per_dumpling: 0.8 }).match(/keep \$/g)).toHaveLength(1)
  })

  it('shows where numbers come from on hover', () => {
    const tips = html(machine, { menu_price_per_dumpling: 0.8 })
    expect(tips).toContain('dumplings a day: 90 dumplings a day. Your choice: a made-up guess"')
    expect(tips).toMatch(/title="Worked out from: pork in each dumpling, [^"]*latest store prices\."/)
    expect(tips).toMatch(/title="[^"]*A folder is paid for a whole shift[^"]*shortest shift a folder is paid for[^"]*">\$0\.50</)
  })

  it('says on hover that the buying cost is scaled to your dumpling weight', () => {
    const recipe = { pork_g: 4, cabbage_g: 3, wrapper_g: 1, wrapper_dough_g: 2, other_filling_g: 1, buy_dumpling_g: 5 } // the wrapper counts wet
    expect(html(summary, recipe)).toMatch(/title="[^"]*A frozen dumpling weighs 5 g and yours weighs 10 g \([^"]*to match one of yours by weight\.[^"]*">\$0\.42 a dumpling</)
    expect(text(summary, recipe)).not.toContain('weighs')
    expect(html(summary)).not.toContain('frozen dumpling weighs')
  })

  it('says what is missing instead of a number', () => {
    const empty = { ...summary, make_per_dumpling: null, buy_per_dumpling: null, cheaper: null, break_even_qty: null, fold: null, break_even_fold: null,
      hand: { make_per_dumpling: null, cheaper: null, break_even_qty: null, missing: ['wage_hr'] },
      missing: ['wage_hr'] }
    const html = renderToStaticMarkup(<Headline summary={empty} qty={null} assumptions={{}} config={{}} />)
    expect(html).toContain('Fill in hourly pay for a folder to see whether making or buying is cheaper.')
    expect(html).toContain('Not worked out yet')
  })
})
