// Fixed costs vs volume: cost per dumpling at each volume, make vs buy, with the break-even marked.
import { costSweep, optimize } from './api'
import { Chart, type Marker } from './Chart'
import { money, whole } from './format'
import type { Assumptions, Config, Summary, SweepPoint, SweepResult } from './types'
import { Source } from './Source'
import { Loading, Problem } from './ui'
import { planRequest } from './plan'
import { volumes } from './scale'
import type { ShockPercents } from './shocks'
import { useLoad } from './useLoad'
import { FINISHED, payback } from './words'
import { breakEven as inWords, movers, pricesAround, VOLUMES } from './whatMoves'

type Props = {
  config: Config; qty: number | null; /** your menu price now */ price: number | null; shocks: ShockPercents; summary: Summary; assumptions: Assumptions
}

/** make cost at x, read off the line between the two nearest points */
function makeAt(points: SweepPoint[], x: number): number | undefined {
  const i = points.findIndex((p) => p.qty >= x)
  if (i <= 0) return undefined
  const [a, b] = [points[i - 1], points[i]]
  return a.make_per_dumpling + ((x - a.qty) / (b.qty - a.qty)) * (b.make_per_dumpling - a.make_per_dumpling)
}

/** the same sweep again, for the cheaper way of folding, with one input changed at a time */
function WhatMoves({ config, assumptions, qty, price, shocks }: Omit<Props, 'summary'>) {
  const inputs = movers(FINISHED.reduce((sum, k) => sum + Number(config[k] ?? assumptions[k]?.value), 0))
  const run = useLoad(
    () => Promise.all(inputs.map(async (m) => ({
      name: m.name,
      at: await Promise.all(m.settings.map(async ([, change]) =>
        (await costSweep({ quantities: VOLUMES, config: { ...config, ...change, labor_mode: 'cheaper' } })).break_even_qty[0] ?? null)),
    }))),
    JSON.stringify([config, inputs]),
  )
  const prices = price === null || qty === null ? [] : pricesAround(price)
  const earn = useLoad(
    () => Promise.all(prices.map((menu_price) => optimize({ ...planRequest({}, shocks), menu_price, qty_per_day: qty ?? undefined, config }))),
    JSON.stringify([config, prices, qty, shocks]),
  )
  return (
    <div className="card stack">
      <h3>What moves this answer</h3>
      {run.error && <Problem what="work out what moves it" error={run.error} />}
      {earn.error && <Problem what="work out what the menu price earns" error={earn.error} />}
      {!run.data && run.loading && <Loading what="what moves it" />}
      {run.data && (
        <table>
          <thead>
            <tr>
              <th>If you change</th>
              <th colSpan={2}>Making, the cheaper way, and buying cost the same at, dumplings a day</th>
            </tr>
          </thead>
          <tbody>
            {run.data.map((row, i) => (
              <tr key={row.name}>
                <td>{row.name[0].toUpperCase() + row.name.slice(1)}</td>
                {row.at.map((q, j) => (
                  <td key={j}>
                    <span className="muted">{inputs[i].settings[j][0]} →</span> {inWords(q)}
                  </td>
                ))}
              </tr>
            ))}
            {earn.data?.length === 2 && (
              <tr>
                <td>Menu price, profit a day</td>
                {earn.data.map((p) => (
                  <td key={p.menu_price}>
                    <span className="muted">{money(p.menu_price)} →</span> {money(p.profit_per_day)}
                  </td>
                ))}
              </tr>
            )}
          </tbody>
        </table>
      )}
    </div>
  )
}

export function MakeOrBuy({ config, qty, price, shocks, summary, assumptions }: Props) {
  const quantities = volumes(qty, Math.max(summary.break_even_qty ?? 0, summary.hand.break_even_qty ?? 0))
  const by = (labor_mode: 'hand' | 'machine') => costSweep({ quantities, config: { ...config, labor_mode } })
  const sweep = useLoad(() => Promise.all([by('hand'), by('machine')]), JSON.stringify([quantities, config]))
  const [d, machine] = sweep.data ?? []
  const markers = (s: SweepResult, how: string): Marker[] =>
    s.break_even_qty.map((x) => ({ x, y: makeAt(s.points, x), label: `break-even by ${how}` }))

  return (
    <section id="make-or-buy" className="card stack">
      <h2>Fixed costs vs volume (Potter ch. 4)</h2>
      <p>
        <Source tip={`${d ? `${payback(d.machine_payback)} ` : ''}That is with the vendor's 4,800/hr claim, on a machine made for 14–18 g dumplings, smaller than ours.`}>
          What one dumpling costs
        </Source>
        , depending on how many you sell a day.
      </p>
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
          <WhatMoves config={config} assumptions={assumptions} qty={qty} price={price} shocks={shocks} />
        </>
      )}
    </section>
  )
}
