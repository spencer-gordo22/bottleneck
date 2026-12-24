// Section 1: cost per dumpling at each volume, make vs buy, with the break-even marked.
import { costSweep } from './api'
import { Chart, type Marker } from './Chart'
import type { Assumptions, Config, Summary, SweepPoint, SweepResult } from './types'
import { Loading, Problem } from './ui'
import { volumes } from './scale'
import { useLoad } from './useLoad'
import { FINISHED, margin, money, note, payback, SIDE, VENDOR, whole } from './words'
import { biggest, breakEven as inWords, movers, VOLUMES } from './whatMoves'

/** make cost at x, read off the line between the two nearest points */
function makeAt(points: SweepPoint[], x: number): number | undefined {
  const i = points.findIndex((p) => p.qty >= x)
  if (i <= 0) return undefined
  const [a, b] = [points[i - 1], points[i]]
  return a.make_per_dumpling + ((x - a.qty) / (b.qty - a.qty)) * (b.make_per_dumpling - a.make_per_dumpling)
}

/** where one way of making costs the same as buying */
function crossed(d: SweepResult): string {
  const at = d.break_even_qty
  const first = d.points.find((p) => p.cheaper && p.cheaper !== 'tie')?.cheaper
  if (at.length === 1 && first && first !== 'tie')
    return `the lines cross at ${whole(at[0])} dumplings a day. Below that, ${SIDE[first]} is cheaper; above it, ${SIDE[first === 'make' ? 'buy' : 'make']} is.`
  if (at.length === 0 && first) return `${SIDE[first]} is cheaper at every volume shown.`
  return `the lines cross at ${at.map(whole).join(' and ')} dumplings a day.`
}

/** the same sweep again, for the cheaper way of folding, with one input changed at a time */
function WhatMoves({ config, assumptions }: { config: Config; assumptions: Assumptions }) {
  const inputs = movers(FINISHED.reduce((sum, k) => sum + Number(config[k] ?? assumptions[k]?.value), 0))
  const run = useLoad(
    () => Promise.all(inputs.map(async (m) => ({
      name: m.name,
      at: await Promise.all(m.settings.map(async ([, change]) =>
        (await costSweep({ quantities: VOLUMES, config: { ...config, ...change, labor_mode: 'cheaper' } })).break_even_qty[0] ?? null)),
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
                <th colSpan={2}>Making, the cheaper way, and buying cost the same at</th>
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

export function MakeOrBuy({ config, qty, summary, assumptions }: {
  config: Config; qty: number | null; summary: Summary; assumptions: Assumptions
}) {
  const { make_per_dumpling: make, buy_per_dumpling: buy, fold } = summary
  const price = (config.menu_price_per_dumpling ?? assumptions.menu_price_per_dumpling?.value ?? null) as number | null
  const quantities = volumes(qty, Math.max(summary.break_even_qty ?? 0, summary.hand.break_even_qty ?? 0))
  const by = (labor_mode: 'hand' | 'machine') => costSweep({ quantities, config: { ...config, labor_mode } })
  const sweep = useLoad(() => Promise.all([by('hand'), by('machine')]), JSON.stringify([quantities, config]))
  const [d, machine] = sweep.data ?? []
  const markers = (s: SweepResult, how: string): Marker[] =>
    s.break_even_qty.map((x) => ({ x, y: makeAt(s.points, x), label: `break-even by ${how}` }))

  return (
    <section id="make-or-buy" className="card stack">
      <span className="label">1 · Make or buy</span>
      <h2>What one dumpling costs, depending on how many you sell a day</h2>
      {price !== null && make !== null && buy !== null && (
        <p>
          At {money(price)} on the menu{qty !== null && ` and ${whole(qty)} sold a day`}, you {margin(price, make, qty)} by making
          your own{fold === 'machine' && ` with a folding machine ${VENDOR}`}. You {margin(price, buy, qty)} by buying from the supplier.
        </p>
      )}
      {sweep.error && <Problem what="work out the costs" error={sweep.error} />}
      {!d && sweep.loading && <Loading what="the costs" />}
      {d && machine && (
        <>
          <Chart
            title="Cost per dumpling for making and buying, by dumplings sold a day"
            series={[
              { name: 'Making your own by hand', tone: 'make', points: d.points.map((p) => ({ x: p.qty, y: p.make_per_dumpling })) },
              { name: 'Making your own by machine', tone: 'make dashed', points: machine.points.map((p) => ({ x: p.qty, y: p.make_per_dumpling })) },
              { name: 'Buying from the supplier', tone: 'buy', points: d.points.map((p) => ({ x: p.qty, y: p.buy_per_dumpling })) },
            ]}
            markers={[...markers(machine, 'machine'), ...markers(d, 'hand')]}
            xLabel="dumplings a day"
            xFormat={whole}
            yFormat={money}
          />
          <p>With a folding machine {VENDOR}, {crossed(machine)}</p>
          <p>Folding by hand, {crossed(d)}</p>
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
