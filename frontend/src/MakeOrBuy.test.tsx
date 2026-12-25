// made-up values only. renders to plain html with react-dom/server: no browser or extra test library
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { MakeOrBuy } from './MakeOrBuy'
import { NO_SHOCKS } from './shocks'

it('says it is loading until the chart is there', () => {
  const html = renderToStaticMarkup(<MakeOrBuy qty={100} price={0.5} shocks={NO_SHOCKS} assumptions={{}} config={{ menu_price_per_dumpling: 0.5 }} />)
  expect(html).toBe('<p class="muted">Loading the costs…</p>')
})
