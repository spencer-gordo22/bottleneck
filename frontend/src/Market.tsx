// California prices: what other places charge for one dumpling, next to your menu price.
import { change, money } from './format'
import type { Competitors } from './types'
import { Section } from './Section'
import { Bars, type Bar } from './ui'

export function Market({ data, price, from }: {
  data: Competitors; /** your menu price now */ price: number | null; /** where it comes from */ from: string
}) {
  const { competitors, median_per_piece: median } = data
  const shops = data.of - 1 // without us
  const rows: Bar[] = competitors.map((c) => ({
    name: c.name, value: c.per_piece, tag: c.dumpling === 'jiaozi' ? 'jiaozi' : 'soup', href: c.url, note: c.status && 'status unclear',
    tip: `${c.name}, ${c.city}: ${c.pieces} ${c.item}, ${money(c.price)}. Read ${c.read}.${c.status ? ` Status: ${c.status}.` : ''} ${c.url}`,
  }))
  if (price !== null) rows.push({ name: 'You', value: price, tag: 'jiaozi', best: true, tip: from })
  rows.sort((a, b) => a.value - b.value)
  return (
    <Section id="market" title="California prices">
      <Bars rows={rows} line={median === null ? undefined : { at: median, label: `jiaozi median ${money(median)} (${shops} ${shops === 1 ? 'shop' : 'shops'})${price === null ? '' : `, you ${change(median, price).replace('−', '−\u2060')}`}` /* the joiner keeps the minus with its number on a phone */ }} />
    </Section>
  )
}
