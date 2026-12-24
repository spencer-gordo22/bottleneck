// California prices: what other places charge for one dumpling, next to your menu price.
import type { Competitors } from './types'
import { Bars, type Bar } from './ui'
import { money } from './words'

export function Market({ data, price, from }: {
  data: Competitors; /** your menu price now */ price: number | null; /** where it comes from */ from: string
}) {
  const { competitors, median_per_piece: median } = data
  const rows: Bar[] = competitors.map((c) => ({
    name: c.name, value: c.per_piece, tag: c.dumpling, href: c.url,
    tip: `${c.name}, ${c.city}: ${c.pieces} ${c.item}, ${money(c.price)}. Read ${c.read}. ${c.url}`,
  }))
  if (price !== null) rows.push({ name: 'You', value: price, tag: 'jiaozi', best: true, tip: from })
  rows.sort((a, b) => a.value - b.value)
  // compared as shown, to the cent
  const off = price === null || median === null ? null : Math.round(price * 100) - Math.round(median * 100)
  return (
    <section id="market" className="card stack">
      <h2>California prices</h2>
      <Bars rows={rows} line={median === null ? undefined : { at: median, label: `jiaozi median ${money(median)}` }} />
      {off !== null && <p>{off === 0 ? "You're right at the CA median." : `You're ${money(Math.abs(off) / 100)} ${off < 0 ? 'below' : 'above'} the CA median.`}</p>}
    </section>
  )
}
