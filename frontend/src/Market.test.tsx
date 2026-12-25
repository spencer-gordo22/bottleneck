// made-up values only. renders to plain html with react-dom/server: no browser or extra test library
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { Market } from './Market'
import type { Competitor, Competitors } from './types'

const place = (name: string, price: number, pieces: number, dumpling: Competitor['dumpling']): Competitor => ({
  name, city: 'Nowhere', item: 'made-up dumplings', pieces, price, per_piece: price / pieces, dumpling, kind: 'sourced', url: `https://${name}.test`, read: '2030-01-02',
})
const data: Competitors = {
  ok: true, competitors: [place('dear', 20, 5, 'soup dumpling'), place('mid', 6, 3, 'jiaozi'), place('low', 2, 2, 'jiaozi')],
  median_per_piece: 1.5, menu_price: 1.2, rank: 2, of: 3,
}
const html = (price: number | null, d = data) => renderToStaticMarkup(<Market data={d} price={price} from="a made-up menu" />)

it('sorts everyone by the price of one dumpling, with you standing out and each kind tagged', () => {
  const rows = [...html(1.2).matchAll(/<div class="hbar\b ?([^"]*)".*?<span class="name">(.*?)<span class="tag">([^<]+)<.*?width:([\d.]+)%.*?<button[^>]*>(\$[\d.]+)<\/button><\/span><\/div>/g)]
    .map((m) => [m[2].replace(/<[^>]+>/g, '').trim(), m[1].trim(), m[3], Number(m[4]), m[5]])
  expect(rows).toEqual([['low', '', 'jiaozi', 25, '$1.00'], ['You', 'best', 'jiaozi', 30, '$1.20'],
    ['mid', '', 'jiaozi', 50, '$2.00'], ['dear', '', 'soup', 100, '$4.00']])
  expect(html(null)).not.toContain('You')
})

it('links each price to its page and says what it is for', () => {
  expect(html(1.2)).toContain('title="mid, Nowhere: 3 made-up dumplings, $6.00. Read 2030-01-02. https://mid.test">$2.00<')
  expect(html(1.2)).toContain('title="a made-up menu">$1.20<')
  expect(html(1.2)).toContain('<a href="https://mid.test">mid</a>')
})

it('says when a place may be closed, by its name and in its source', () => {
  const shut = { ...data, competitors: [{ ...data.competitors[1], status: 'a made-up closed sign' }] }
  expect(html(1.2, shut)).toMatch(/<a href="https:\/\/mid\.test">mid<\/a> \(status unclear\)/)
  expect(html(1.2, shut)).toContain('Read 2030-01-02. Status: a made-up closed sign. https://mid.test"')
  expect(html(1.2)).not.toContain('unclear')
})

it('says in one line where you are against the median jiaozi, and draws it', () => {
  expect(html(1.2)).toContain('>jiaozi median $1.50 (2 shops), you −\u2060$0.30</p>')
  expect(html(1.75)).toContain(', you +$0.25</p>')
  expect(html(1.501)).toContain(', you $0.00</p>')
  expect(html(null)).toContain('>jiaozi median $1.50 (2 shops)</p>')
  expect(html(null, { ...data, of: 2 })).toContain(' (1 shop)</p>')
  expect(html(1.2)).toContain('left:37.5%') // 1.50 of 4.00
  expect(html(1.2, { ...data, median_per_piece: null })).not.toMatch(/median/)
})
