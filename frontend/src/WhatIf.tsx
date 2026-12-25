// Price shocks: what the prices you moved do to the best plan, and 16 weeks of make vs buy: when stock runs out and when the supplier follows.
import { runScenario } from './api'
import { Chart, type Marker } from './Chart'
import { money, pct } from './format'
import type { Assumptions, Config, Ingredient, OptimizeResult } from './types'
import { Section } from './Section'
import { Source } from './Source'
import { Loading, Problem } from './ui'
import { toFractions, type ShockPercents } from './shocks'
import { useLoad } from './useLoad'
import { breakEvenMove, INGREDIENTS, lagFor, note, shockLines, sourceOf, stockFor } from './words'

const RUN_OUT_ORDER: Ingredient[] = ['pork', 'flour', 'cabbage']
const STOCK: Record<Ingredient, string> = { pork: 'inventory_pork_lbs', flour: 'inventory_flour_lbs', cabbage: 'inventory_cabbage_lbs' }
/** what the second and third line at the top mean */
const SHOCK_TIPS = [
  'The first week every cost has moved: pork, flour and cabbage once the old stock is used up, frozen once the supplier changes its price, seasoning, fuel and rent right away.',
  'Every price above moved together, 5% at a time from -50% to +200%, until another plan costs less than today’s best one.',
]

export function WhatIf(props: {
  plan: OptimizeResult | null
  /** the shocks once the sliders stop moving */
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
    const labels = new Map([...weeks].map(([w, ings]) => [w, [`${ings.join(', ')} out`]]))
    // it only passes on food: with fuel or rent alone its price stays put
    if (shocks.pork || shocks.flour || shocks.cabbage || shocks.seasoning) labels.set(d.buy_price_change_week, [...(labels.get(d.buy_price_change_week) ?? []), 'supplier reprices'])
    for (const [x, l] of [...labels].sort((a, b) => a[0] - b[0])) markers.push({ x, label: l.join(', ') })
  }
  const now = (k: string) => Number(config[k] ?? assumptions[k]?.value)

  return (
    <Section id="what-if" title="Price shocks and buffers (Potter ch. 1)">
      {plan && plan.full_hit_week !== null && (
        <div className="taps" aria-live="polite">
          {shockLines(plan).map((line, i) => (
            <p key={line}>
              {i === 0 ? <strong>{line}</strong> : <Source tip={SHOCK_TIPS[i - 1]}>{line}</Source>}
            </p>
          ))}
        </div>
      )}
      {run.error && <Problem what="run the next 16 weeks" error={run.error} />}
      {!d && run.loading && <Loading what="the next 16 weeks" />}
      {d && (
        <>
          {/* the way the shop folds now, unlike the headline */}
          <p>{breakEvenMove(config.labor_mode ?? 'hand', d.break_even_qty, moved)}</p>
          <Chart
            title="Cost per dumpling for making and buying over the next 16 weeks"
            series={[
              { name: 'Make', tone: 'make', points: d.weeks.map((w) => ({ x: w.week, y: w.make_per_dumpling })) },
              { name: 'Buy', tone: 'buy', points: d.weeks.map((w) => ({ x: w.week, y: w.buy_per_dumpling })) },
            ]}
            markers={markers}
            xLabel="week"
            xFormat={String}
            yFormat={money}
          />
          <p className="muted taps">
            <Source
              tip={`Pork, flour and cabbage keep their old price until the stock runs out. Seasoning, fuel and rent move right away.\n${RUN_OUT_ORDER.map((ing) => {
                const week = d.run_out[ing].run_out_week
                return `${INGREDIENTS[ing]} ${week === null ? 'lasts past week 16' : `runs out in week ${week}`}. ${sourceOf(STOCK[ing], assumptions[STOCK[ing]])}`
              }).join('\n')}`}
            >
              {stockFor(Math.min(...RUN_OUT_ORDER.map((ing) => d.run_out[ing].weeks_of_stock ?? Infinity)))}
            </Source>
            <Source tip={[sourceOf('passthrough_pct', assumptions.passthrough_pct), ...d.notes.map(note)].join('\n')}>{pct(now('passthrough_pct'))} passthrough</Source>
            <Source tip={sourceOf('passthrough_lag_months', assumptions.passthrough_lag_months)}>{lagFor(now('passthrough_lag_months'))}</Source>
          </p>
        </>
      )}
    </Section>
  )
}
