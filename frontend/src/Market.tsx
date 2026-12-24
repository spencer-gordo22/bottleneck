// California prices: what other places charge for one dumpling, next to your menu price.
import { change, money } from './format'
import type { Competitors } from './types'
import { Bars, type Bar } from './ui'

export function Market({ data, price, from }: {
  data: Competitors; /** your menu price now */ price: number | null; /** where it comes from */ from: string
}) {
  const { competitors, median_per_piece: median } = data
  const rows: Bar[] = competitors.map((c) => ({
    name: c.name, value: c.per_piece, tag: c.dumpling === 'jiaozi' ? 'jiaozi' : 'soup', href: c.url,
    tip: `${c.name}, ${c.city}: ${c.pieces} ${c.item}, ${money(c.price)}. Read ${c.read}. ${c.url}`,
  }))
  if (price !== null) rows.push({ name: 'You', value: price, tag: 'jiaozi', best: true, tip: from })
  rows.sort((a, b) => a.value - b.value)
  const off = price === null || median === null ? null : change(median, price)
  return (
    <section id="market" className="card stack">
      <h2>California prices</h2>
      <Bars rows={rows} line={median === null ? undefined : { at: median, label: `jiaozi median ${money(median)}` }} />
      {off !== null && <p>{off === '$0.00' ? "You're right at the CA median." : `You're ${off.slice(1)} ${off[0] === '+' ? 'above' : 'below'} the CA median.`}</p>}
    </section>
  )
}
