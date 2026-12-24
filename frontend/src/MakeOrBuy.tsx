// Section 1: cost per dumpling at each volume, make vs buy, with the break-even marked.
import { costSweep } from './api'
import { Chart, type Marker } from './Chart'
import type { Assumptions, Config, SweepPoint } from './types'
import { Loading, Problem } from './ui'
import { volumes } from './scale'
import { useLoad } from './useLoad'
import { money, note, payback, SIDE, whole } from './words'
import { biggest, breakEven as inWords, movers, VOLUMES } from './whatMoves'

/** make cost at x, read off the line between the two nearest points */
function makeAt(points: SweepPoint[], x: number): number | undefined {
  const i = points.findIndex((p) => p.qty >= x)
  if (i <= 0) return undefined
  const [a, b] = [points[i - 1], points[i]]
  return a.make_per_dumpling + ((x - a.qty) / (b.qty - a.qty)) * (b.make_per_dumpling - a.make_per_dumpling)
}

const GRAMS = ['pork_g', 'cabbage_g', 'wrapper_g', 'other_filling_g']

/** the same sweep again with one input changed at a time */
function WhatMoves({ config, assumptions }: { config: Config; assumptions: Assumptions }) {
  const inputs = movers(GRAMS.reduce((sum, k) => sum + Number(config[k] ?? assumptions[k]?.value), 0))
  const run = useLoad(
    () => Promise.all(inputs.map(async (m) => ({
      name: m.name,
      at: await Promise.all(m.settings.map(async ([, change]) =>
        (await costSweep({ quantities: VOLUMES, config: { ...config, ...change } })).break_even_qty[0] ?? null)),
    }))),
    JSON.stringify([config, inputs]),
  )
  return (
    <div className="card stack">
      <h3>What moves this answer</h3>
      {run.error && <Problem what="work out what moves it" error={run.error} />}
      {!run.data && run.loading && <Loading what="what moves it" />}
      {run.data && (
        <>
          <p>{biggest(run.data)}</p>
          <table>
            <thead>
              <tr>
                <th>If you change</th>
                <th colSpan={2}>Making and buying cost the same at</th>
              </tr>
            </thead>
            <tbody>
              {run.data.map((row, i) => (
                <tr key={row.name}>
                  <td>{row.name[0].toUpperCase() + row.name.slice(1)}</td>
                  {row.at.map((q, j) => (
                    <td key={j}>
                      {inWords(q)} <span className="muted">{inputs[i].settings[j][0]}</span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  )
}

export function MakeOrBuy({ config, qty, breakEven, assumptions }: {
  config: Config; qty: number | null; breakEven: number | null; assumptions: Assumptions
}) {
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
          <WhatMoves config={config} assumptions={assumptions} />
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
