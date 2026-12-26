// Fixed costs: cost per dumpling at each volume, make vs buy, with the break-even marked.
import { costSweep, optimize, optimizeMany } from './api'
import { Chart, type Marker } from './Chart'
import { dollars, money, whole } from './format'
import type { Assumptions, Config, SweepPoint, SweepResult } from './types'
import { Source } from './Source'
import { Loading, Problem } from './ui'
import { planRequest } from './plan'
import { volumes } from './scale'
import type { ShockPercents } from './shocks'
import { useLoad, useSettled } from './useLoad'
import { FINISHED, payback } from './words'
import { breakEven as inWords, lowest, movers, pricesAround } from './whatMoves'

type Props = {
  config: Config; qty: number | null; /** your menu price now */ price: number | null; shocks: ShockPercents; assumptions: Assumptions
}

/** make cost at x, read off the line between the two nearest points */
function makeAt(points: SweepPoint[], x: number): number | undefined {
  const i = points.findIndex((p) => p.qty >= x)
  if (i <= 0) return undefined
  const [a, b] = [points[i - 1], points[i]]
  return a.make_per_dumpling + ((x - a.qty) / (b.qty - a.qty)) * (b.make_per_dumpling - a.make_per_dumpling)
}

/** the break-even again, for the cheaper way of folding unless a row is about the machine, with one input changed at a time */
function WhatMoves({ config, assumptions, qty, price, shocks }: Props) {
  const value = (k: string) => Number(config[k] ?? assumptions[k]?.value)
  const shift = value('min_shift_hours')
  const shocked = Object.values(shocks).some((x) => x !== 0)
  const prices = price === null || qty === null ? [] : pricesAround(price)
  const asked = { ...planRequest({}, shocks), qty_per_day: qty ?? undefined }
  const earn = useLoad(
    () => optimizeMany([{ ...asked, config: { ...config, operator_min_shift_hours: shift } }, ...prices.map((menu_price) => ({ ...asked, menu_price, config }))]),
    JSON.stringify([config, shift, prices, qty, shocks]),
  )
  const [staffed = null, ...earned] = earn.data ?? []
  const inputs = movers(FINISHED.reduce((sum, k) => sum + value(k), 0), shift, staffed)
  const run = useLoad(
    async () => {
      const plans = await optimizeMany(inputs.flatMap((m) => m.settings.map(([, change]) => ({ config: { ...config, ...change } }))))
      return inputs.map((m, i) => ({
        name: m.name,
        at: m.settings.map(([, change], j) => lowest(plans[2 * i + j].break_even_qty, change.labor_mode === 'machine')), // two settings a row
      }))
    },
    // ten plans, and the server counts each one, so it waits longer: a minute of typing at the top stays under its limit. mixing moves none of them
    useSettled(JSON.stringify([{ ...config, hand_share: undefined }, inputs.map((m) => m.settings)]), 1500),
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
              <th>Change</th>
              <th colSpan={2}>
                <Source tip="Sell more than this, and making costs less than frozen. The operator and prep rows are for the machine. The others are for the cheaper way, hand or machine.">Break-even a day</Source>
              </th>
            </tr>
          </thead>
          <tbody>
            {run.data.map((row, i) => (
              <tr key={row.name}>
                <td>
                  <Source tip={`${inputs[i].about[0].toUpperCase()}${inputs[i].about.slice(1)}.`}>{row.name}</Source>
                  {inWords(row.at[0]) === inWords(row.at[1]) && <span className="muted"> (no effect today)</span>}
                </td>
                {row.at.map((q, j) => (
                  <td key={j}>
                    <span className="muted">{inputs[i].settings[j][0]} →</span> {inWords(q)}
                  </td>
                ))}
              </tr>
            ))}
            {earned.length === 2 && (
              <tr>
                <td>
                  <Source tip="Profit a day with the menu price 10% lower and 10% higher, if you sell as many. It doesn't move the break-even.">Menu price</Source>
                  {shocked && ' with your price changes'}
                </td>
                {earned.map((p, i) => (
                  <td key={i}>
                    <span className="muted">{money(p.menu_price)}</span> {Math.round(p.profit_per_day) < 0 ? 'loses' : 'earns'} {dollars(Math.abs(p.profit_per_day))} a day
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

export function MakeOrBuy({ config, qty, price, shocks, assumptions }: Props) {
  const sweep = useLoad(async () => {
    const { hand, machine } = (await optimize({ config })).break_even_qty // the plan's have the shocks in them
    const quantities = volumes(qty, [machine, hand])
    return Promise.all((['hand', 'machine'] as const).map((labor_mode) => costSweep({ quantities, config: { ...config, labor_mode } })))
  }, JSON.stringify([qty, config]))
  const [d, machine] = sweep.data ?? []
  const markers = (s: SweepResult, how: string): Marker[] =>
    s.break_even_qty.map((x) => ({ x, y: makeAt(s.points, x), label: `${how} break-even ${whole(x)} a day` }))

  return (
    <>
      {sweep.error && <Problem what="work out the costs" error={sweep.error} />}
      {!d && sweep.loading && <Loading what="the costs" />}
      {d && machine && (
        <>
          <p className="muted">
            <Source tip={`Potter's fixed costs: a shift or the machine costs the same however many you sell. ${payback(d.machine_payback)} The machine's speed is the vendor's claim, not tested. It makes 35 g dumplings too, but the vendor doesn't say how fast.`}>
              The more you sell, the less fixed cost each dumpling carries.
            </Source>
            {Object.values(shocks).some((x) => x !== 0) && ' This uses today\'s prices, not your price changes.'}
          </p>
          <Chart
            title="Cost per dumpling as you sell more"
            series={[
              { name: 'Hand', tone: 'make', points: d.points.map((p) => ({ x: p.qty, y: p.make_per_dumpling })) },
              { name: 'Machine', tone: 'make dashed', points: machine.points.map((p) => ({ x: p.qty, y: p.make_per_dumpling })) },
              { name: 'Frozen', tone: 'buy', points: d.points.map((p) => ({ x: p.qty, y: p.buy_per_dumpling })) },
            ]}
            markers={[...markers(machine, 'machine'), ...markers(d, 'hand')]}
            xLabel="dumplings a day"
            xFormat={whole}
            yFormat={money}
          />
          <WhatMoves config={config} assumptions={assumptions} qty={qty} price={price} shocks={shocks} />
        </>
      )}
    </>
  )
}
