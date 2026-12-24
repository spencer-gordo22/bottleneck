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

describe('Headline', () => {
  it('states the finding and both costs with units', () => {
    const html = renderToStaticMarkup(<Headline summary={summary} qty={90} assumptions={assumptions} config={{}} />)
    expect(html).toContain('<h1>Should you make your own dumplings or buy them frozen?</h1>')
    expect(html).toContain('Buy them if you sell under 60 a day, make them if you sell more. You sell 90, so making your own is cheaper.')
    expect(html).toContain('$0.30 a dumpling')
    expect(html).toContain('$0.42 a dumpling')
    expect(html).toContain("Right now you&#x27;re buying from the supplier.")
  })

  it('says so when a machine is the cheaper way, and keeps the answer by hand underneath', () => {
    const machine: Summary = { ...summary, fold: 'machine', break_even_fold: 'machine', make_per_dumpling: 0.2, break_even_qty: 40,
      hand: { make_per_dumpling: 0.5, cheaper: 'buy', break_even_qty: 120, missing: [] } }
    const text = (s: Summary) => renderToStaticMarkup(<Headline summary={s} qty={90} assumptions={assumptions} config={{}} />).replace(/<[^>]+>/g, '')
    expect(text(machine)).toContain('so making your own with a folding machine is cheaper (assumes the vendor&#x27;s 4,800/hr claim).')
    expect(text(machine)).toContain('If you only fold by hand: buy them if you sell under 120 a day, make them if you sell more. You sell 90, so buying from the supplier is cheaper.')
    expect(text(machine)).toContain('$0.20 a dumplingwith a folding machine; $0.50 if you fold by hand')
    expect(text(summary)).not.toMatch(/only fold by hand|machine|vendor/)
  })

  it('shows what you keep on each dumpling and each day, at the menu price now', () => {
    const text = (config: Config, s = summary) =>
      renderToStaticMarkup(<Headline summary={s} qty={90} assumptions={assumptions} config={config} />).replace(/<[^>]+>/g, '')
    const at = text({ menu_price_per_dumpling: 0.8 })
    expect(at).toContain('At $0.80 on the menu, you keep $0.50 a dumpling, $45 a day.') // 0.80 - 0.30, x 90
    expect(at).toContain('At $0.80 on the menu, you keep $0.38 a dumpling, $34 a day.') // 0.80 - 0.42, x 90
    expect(text({ menu_price_per_dumpling: 0.8 }, { ...summary, buy_per_dumpling: null }).match(/you keep \$/g)).toHaveLength(1)
    expect(text({})).toContain('Fill in menu price per dumpling to see what you keep on each one.')
    expect(text({})).not.toContain('on the menu')
  })

  it('shows where numbers come from on hover', () => {
    const html = renderToStaticMarkup(<Headline summary={summary} qty={90} assumptions={assumptions} config={{}} />)
    expect(html).toContain('title="dumplings a day: 90 dumplings a day. Your choice: a made-up guess"')
    expect(html).toMatch(/title="Worked out from: pork in each dumpling, [^"]*latest store prices\."/)
  })

  it('says the buying cost is scaled to your dumpling weight', () => {
    const recipe = { pork_g: 4, cabbage_g: 3, wrapper_g: 1, wrapper_dough_g: 2, other_filling_g: 1, buy_dumpling_g: 5 } // the wrapper counts wet
    const html = renderToStaticMarkup(<Headline summary={summary} qty={90} assumptions={assumptions} config={recipe} />)
    expect(html).toMatch(/A frozen dumpling weighs <span[^>]*>5 g<\/span> and\s*yours weighs <span[^>]*>10 g<\/span>/)
    expect(renderToStaticMarkup(<Headline summary={summary} qty={90} assumptions={assumptions} config={{}} />)).not.toContain('frozen dumpling weighs')
  })

  it('explains the paid shift when folding by hand', () => {
    const shift = { min_shift_hours: 3, fold_rate_per_hr: 50, folders: 1 } // one shift folds 150
    const text = (qty: number, s = summary) =>
      renderToStaticMarkup(<Headline summary={s} qty={qty} assumptions={assumptions} config={shift} />).replace(/<[^>]+>/g, '')
    expect(text(75)).toContain('you pay for a shift of at least 3 hours. Your 75 dumplings only take about 1.5 hours')
    expect(text(75)).toContain('Up to 150 a day, folding more adds no pay.')
    expect(text(200)).toContain('Your 200 dumplings take about 4 hours, so you pay for the time it takes.')
    shift.folders = 2
    expect(text(75)).toContain('you pay 2 people for a shift each of at least 3 hours. Your 75 dumplings only take about 0.8 hours each')
    expect(text(75, { ...summary, labor_mode: 'machine' })).not.toContain('shift')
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
