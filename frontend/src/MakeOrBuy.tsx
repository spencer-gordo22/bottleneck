// Section 1: cost per dumpling at each volume, make vs buy, with the break-even marked.
import { costSweep } from './api'
import { Chart, type Marker } from './Chart'
import type { Config, SweepPoint } from './types'
import { Loading, Problem } from './ui'
import { volumes } from './scale'
import { useLoad } from './useLoad'
import { money, note, payback, SIDE, whole } from './words'

/** make cost at x, read off the line between the two nearest points */
function makeAt(points: SweepPoint[], x: number): number | undefined {
  const i = points.findIndex((p) => p.qty >= x)
  if (i <= 0) return undefined
  const [a, b] = [points[i - 1], points[i]]
  return a.make_per_dumpling + ((x - a.qty) / (b.qty - a.qty)) * (b.make_per_dumpling - a.make_per_dumpling)
}

export function MakeOrBuy({ config, qty, breakEven }: { config: Config; qty: number | null; breakEven: number | null }) {
  const quantities = volumes(qty, breakEven)
  const sweep = useLoad(() => costSweep({ quantities, config }), JSON.stringify([quantities, config]))
  const d = sweep.data
  const markers: Marker[] = (d?.break_even_qty ?? []).map((x) => ({ x, y: makeAt(d!.points, x), label: 'break-even' }))
  const first = d?.points.find((p) => p.cheaper && p.cheaper !== 'tie')?.cheaper
  const crossings = d?.break_even_qty ?? []

  return (
    <section id="make-or-buy" className="card stack">
      <span className="label">1 · Make or buy</span>
      <h2>What one dumpling costs, depending on how many you sell a day</h2>
      {sweep.error && <Problem what="work out the costs" error={sweep.error} />}
      {!d && sweep.loading && <Loading what="the costs" />}
      {d && (
        <>
          <Chart
            title="Cost per dumpling for making and buying, by dumplings sold a day"
            series={[
              { name: 'Making your own', tone: 'make', points: d.points.map((p) => ({ x: p.qty, y: p.make_per_dumpling })) },
              { name: 'Buying from the supplier', tone: 'buy', points: d.points.map((p) => ({ x: p.qty, y: p.buy_per_dumpling })) },
            ]}
            markers={markers}
            xLabel="dumplings a day"
            xFormat={whole}
            yFormat={money}
          />
          <p>
            {crossings.length === 1 && first && first !== 'tie'
              ? `The lines cross at ${whole(crossings[0])} dumplings a day. Below that, ${SIDE[first]} is cheaper; above it, ${SIDE[first === 'make' ? 'buy' : 'make']} is.`
              : crossings.length === 0 && first
                ? `${SIDE[first][0].toUpperCase()}${SIDE[first].slice(1)} is cheaper at every volume shown.`
                : `The lines cross at ${crossings.map(whole).join(' and ')} dumplings a day.`}
          </p>
          <p>{payback(d.machine_payback)}</p>
          {d.notes.map((n) => (
            <p key={n} className="muted">
              {note(n)}
            </p>
          ))}
        </>
      )}
    </section>
  )
}
