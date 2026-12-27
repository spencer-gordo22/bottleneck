// Price changes: what the prices you moved do to the cheapest plan, and 16 weeks of make vs buy: when stock runs out and when the supplier follows.
import { runScenario } from './api'
import { Chart, type Marker } from './Chart'
import { money, pct } from './format'
import type { Assumptions, Config, Ingredient, OptimizeResult } from './types'
import { Source } from './Source'
import { Loading, Problem } from './ui'
import { toFractions, type ShockPercents } from './shocks'
import { useLoad } from './useLoad'
import { breakEvenMove, INGREDIENTS, lagFor, note, origin, shockLines, sourceOf, stockFor } from './words'

const RUN_OUT_ORDER: Ingredient[] = ['pork', 'flour', 'cabbage']
const STOCK: Record<Ingredient, string> = { pork: 'inventory_pork_lbs', flour: 'inventory_flour_lbs', cabbage: 'inventory_cabbage_lbs' }
/** what the second and third line at the top mean */
const SHOCK_TIPS = [
  'The first week every cost has changed. Pork, flour and cabbage wait until your stock runs out. Frozen waits until the supplier changes its price. The rest changes right away.',
  'All six prices move together, 5% at a time, from −50% to +200%. This is where another plan first costs less than today’s cheapest.',
]

export function WhatIf(props: {
  plan: OptimizeResult | null
  /** the price changes once they stop moving */
  shocks: ShockPercents
  config: Config
  qty: number | null
  assumptions: Assumptions
}) {
  const { plan, shocks, config, qty, assumptions } = props
  const run = useLoad(
    () => (qty === null ? Promise.reject(new Error('fill in dumplings a day first')) : runScenario({ shocks: toFractions(shocks), qty_per_day: qty, config })),
    JSON.stringify([shocks, qty, config]),
  )
  const d = run.data
  const moved = Object.values(shocks).some((v) => v !== 0)

  const markers: Marker[] = []
  if (d) {
    const weeks = new Map<number, string[]>() // ingredients running out, by week
    for (const ing of RUN_OUT_ORDER) {
      const w = d.run_out[ing].run_out_week
      if (w !== null) weeks.set(w, [...(weeks.get(w) ?? []), ing])
    }
    const labels = new Map([...weeks].map(([w, ings]) => [w, [`${ings.join(', ')} stock used up`]]))
    // it only passes on food: with fuel or the kitchen alone its price stays put
    if (shocks.pork || shocks.flour || shocks.cabbage || shocks.seasoning) labels.set(d.buy_price_change_week, [...(labels.get(d.buy_price_change_week) ?? []), 'frozen price changes'])
    for (const [x, l] of [...labels].sort((a, b) => a[0] - b[0])) markers.push({ x, label: l.join(', ') })
  }
  const now = (k: string) => Number(config[k] ?? assumptions[k]?.value)

  return (
    <>
      {plan && plan.full_hit_week !== null && (
        <div className="taps" aria-live="polite">
          {shockLines(plan).map((line, i) => (
            <p key={line}>
              {i === 0 ? <strong>{line}</strong> : <Source tip={SHOCK_TIPS[i - 1]}>{line}</Source>}
            </p>
          ))}
        </div>
      )}
      {run.error && <Problem what="work out the next 16 weeks" error={run.error} />}
      {!d && run.loading && <Loading what="the next 16 weeks" />}
      {d && (
        <>
          {/* the way the shop folds now, unlike the headline */}
          <p>{breakEvenMove(config.labor_mode ?? 'hand', d.break_even_qty, moved)}</p>
          <Chart
            title="Cost per dumpling over the next 16 weeks"
            series={[
              { name: config.labor_mode === 'machine' ? 'Machine' : 'Hand', tone: 'make', points: d.weeks.map((w) => ({ x: w.week, y: w.make_per_dumpling })) },
              { name: 'Frozen', tone: 'buy', points: d.weeks.map((w) => ({ x: w.week, y: w.buy_per_dumpling })) },
            ]}
            markers={markers}
            xLabel="week"
            xFormat={String}
            yFormat={money}
          />
          <p className="muted taps">
            <Source
              tip={`Potter calls stock a buffer: you pay the old price until it runs out. Seasoning, fuel and kitchen costs change right away.\n${RUN_OUT_ORDER.map((ing) => {
                const week = d.run_out[ing].run_out_week
                return `${INGREDIENTS[ing]} ${week === null ? 'lasts past week 16' : `runs out in week ${week}`}. ${origin(STOCK[ing], assumptions, config, false)}`
              }).join('\n')}`}
            >
              {stockFor(Math.min(...RUN_OUT_ORDER.map((ing) => d.run_out[ing].weeks_of_stock ?? Infinity)))}
            </Source>
            <Source tip={[sourceOf('passthrough_pct', assumptions.passthrough_pct), ...d.notes.map(note)].join('\n')}>Supplier passes on {pct(now('passthrough_pct'))}</Source>
            <Source tip={sourceOf('passthrough_lag_months', assumptions.passthrough_lag_months)}>{lagFor(now('passthrough_lag_months'))}</Source>
            {plan?.best === 'machine' && config.labor_mode !== 'machine' && <span>No machine line until your shop has one.</span>}
          </p>
        </>
      )}
    </>
  )
}
