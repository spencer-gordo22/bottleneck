// made-up values only. renders to plain html with react-dom/server: no browser or extra test library
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { MakeOrBuy } from './MakeOrBuy'
import type { Summary } from './types'

it('says what you keep each way, for the cheaper way to fold', () => {
  const summary: Summary = {
    ok: true, mode: 'buy', labor_mode: 'hand', make_per_dumpling: 0.2, buy_per_dumpling: 0.6, cheaper: 'make', break_even_qty: 40,
    bottleneck: 'fold', missing: [], fold: 'machine', break_even_fold: 'machine',
    hand: { make_per_dumpling: 0.7, cheaper: 'buy', break_even_qty: 120, missing: [] },
  }
  const text = (s: Summary, price?: number) =>
    renderToStaticMarkup(<MakeOrBuy summary={s} qty={100} assumptions={{}} config={price ? { menu_price_per_dumpling: price } : {}} />).replace(/<[^>]+>/g, '')
  expect(text(summary, 0.5)).toContain('At $0.50 on the menu and 100 sold a day, you keep $0.30 a dumpling, $30 a day by making your own ' +
    'with a folding machine (assumes the vendor&#x27;s 4,800/hr claim). You lose $0.10 a dumpling, $10 a day by buying from the supplier.')
  expect(text({ ...summary, fold: 'hand' }, 0.5)).toContain('$30 a day by making your own. You lose')
  expect(text(summary)).not.toContain('on the menu')
})
