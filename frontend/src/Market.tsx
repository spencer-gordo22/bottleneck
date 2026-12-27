// Los Angeles prices: what other places charge for one dumpling, next to your menu price.
import { money } from './format'
import type { Competitors } from './types'
import { Section } from './Section'
import { Source } from './Source'
import { Bars, type Bar } from './ui'

export function Market({ data, price, from }: {
  data: Competitors; /** your menu price now */ price: number | null; /** where it comes from */ from: string
}) {
  const { competitors, median_per_piece: median } = data
  const shops = data.of - 1 // without us
  const left = competitors.filter((c) => c.dumpling !== 'jiaozi').map((c) => c.name) // as in backend/competitors.py
  const rows: Bar[] = competitors.map((c) => ({
    name: c.name, value: c.per_piece, tag: c.dumpling === 'jiaozi' ? 'dumpling' : c.dumpling, href: c.url, note: c.status && 'may be closed',
    tip: `${c.name}, ${c.city}: ${c.pieces} ${c.item}, ${money(c.price)}. Read ${c.read}.${c.status ? ` Status: ${c.status}.` : ''} ${c.url}`,
  }))
  if (price !== null) rows.push({ name: 'You', value: price, tag: 'dumpling', best: true, tip: from })
  rows.sort((a, b) => a.value - b.value)
  return (
    <Section id="market" title="LA prices">
      <Bars rows={rows} line={median === null ? undefined : { at: median, label: (
        <strong>Median: <Source tip="The middle price, from online menus. Soup dumplings and your shop aren't counted.">{money(median)}</Source> ({shops} {shops === 1 ? 'shop' : 'shops'})</strong>
      ) }} />
      {median !== null && left.length > 0 && <small className="muted">Not in the median: {left.join(', ')}. Soup dumplings are a different product.</small>}
    </Section>
  )
}
