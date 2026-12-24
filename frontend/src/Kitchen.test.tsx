// made-up values only. renders to plain html with react-dom/server: no browser or extra test library
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { Kitchen } from './Kitchen'

it('opens on a day 5 times as busy as normal, with the slider right under the title', () => {
  const orders = { orders_per_hour: { value: [2, 3], unit: 'orders/hour, list', kind: 'assumed' as const, source: 'made up', note: '' } }
  const html = renderToStaticMarkup(<Kitchen config={{}} assumptions={orders} laborMode="hand" />)
  expect(html).toContain('<strong>5×</strong> a normal day')
  expect(html).toContain('25 orders') // 5 orders on a normal day
  expect(html).not.toMatch(/<\/h2><p>/)
})

it('offers a new or an experienced folder, by hand only', () => {
  const by = (mode: 'hand' | 'machine') => renderToStaticMarkup(<Kitchen config={{}} assumptions={{}} laborMode={mode} />)
  expect(by('hand')).toMatch(/aria-pressed="true">Experienced folder<.*aria-pressed="false">New folder</)
  expect(by('machine')).not.toContain('New folder')
})
