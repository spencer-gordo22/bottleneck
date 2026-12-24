// Section 2: move store prices and see 16 weeks of make vs buy, when stock runs out and when the supplier follows.
import { useEffect, useState } from 'react'
import { runScenario } from './api'
import { Chart, type Marker } from './Chart'
import type { Assumptions, Config, Ingredient, ShockInput } from './types'
import { Loading, Num, Problem } from './ui'
import { signed, toFractions, type ShockPercents } from './shocks'
import { useLoad } from './useLoad'
import { INGREDIENTS, money, note, sourceOf, whole } from './words'

const RUN_OUT_ORDER: Ingredient[] = ['pork', 'flour', 'cabbage']
const STOCK: Record<Ingredient, string> = { pork: 'inventory_pork_lbs', flour: 'inventory_flour_lbs', cabbage: 'inventory_cabbage_lbs' }

export function WhatIf(props: {
  shocks: ShockPercents
  onChange: (s: ShockPercents) => void
  config: Config
  qty: number | null
  assumptions: Assumptions
}) {
  const { shocks, onChange, config, qty, assumptions } = props
  const [sent, setSent] = useState(shocks) // only ask the server once the slider stops moving
  useEffect(() => {
    const t = setTimeout(() => setSent(shocks), 350)
    return () => clearTimeout(t)
  }, [shocks])
  const run = useLoad(
    () => (qty === null ? Promise.reject(new Error('fill in dumplings a day first')) : runScenario({ shocks: toFractions(sent), qty_per_day: qty, config })),
    JSON.stringify([sent, qty, config]),
  )
  const d = run.data
  const moved = Object.values(sent).some((v) => v !== 0)

  const markers: Marker[] = []
  if (d) {
    const weeks = new Map<number, string[]>() // ingredients running out, by week
    for (const ing of RUN_OUT_ORDER) {
      const w = d.run_out[ing].run_out_week
      if (w !== null) weeks.set(w, [...(weeks.get(w) ?? []), ing])
    }
    const labels = new Map([...weeks].map(([w, ings]) => [w, [`${ings.join(' and ')} run${ings.length > 1 ? '' : 's'} out`]]))
    labels.set(d.buy_price_change_week, [...(labels.get(d.buy_price_change_week) ?? []), 'supplier price changes'])
    for (const [x, l] of [...labels].sort((a, b) => a[0] - b[0])) markers.push({ x, label: l.join(', ') })
  }
  const be = d?.break_even_qty
  const making = `making your own by ${config.labor_mode ?? 'hand'}` // the way the shop folds now, unlike the headline

  return (
    <section id="what-if" className="card stack">
      <span className="label">2 · What if prices change</span>
      <h2>Move store prices and see the next 16 weeks</h2>
      <div className="sliders">
        {(Object.keys(INGREDIENTS) as ShockInput[]).map((k) => (
          <label key={k}>
            <span>
              {INGREDIENTS[k]} <strong>{signed(shocks[k])}</strong>
            </span>
            <input
              type="range"
              min={-30}
              max={50}
              step={5}
              value={shocks[k]}
              aria-label={`${INGREDIENTS[k]} price change`}
              aria-valuetext={signed(shocks[k])}
              onChange={(e) => onChange({ ...shocks, [k]: Number(e.target.value) })}
            />
          </label>
        ))}
      </div>
      {run.error && <Problem what="run the next 16 weeks" error={run.error} />}
      {!d && run.loading && <Loading what="the next 16 weeks" />}
      {d && (
        <>
          <p>
            {!moved
              ? `Move a slider to see what a price change does. Today, ${making} and buying cost the same at ${be?.before == null ? 'no volume' : `${whole(be.before)} dumplings a day`}.`
              : be?.after == null
                ? `With these prices, ${making} and buying never cost the same at any volume.`
                : `With these prices, ${making} and buying cost the same at ${whole(be.after)} dumplings a day, instead of ${be.before == null ? 'never' : whole(be.before)} today.`}
          </p>
          <Chart
            title="Cost per dumpling for making and buying over the next 16 weeks"
            series={[
              { name: 'Making your own', tone: 'make', points: d.weeks.map((w) => ({ x: w.week, y: w.make_per_dumpling })) },
              { name: 'Buying from the supplier', tone: 'buy', points: d.weeks.map((w) => ({ x: w.week, y: w.buy_per_dumpling })) },
            ]}
            markers={markers}
            xLabel="week"
            xFormat={(w) => `week ${w}`}
            yFormat={money}
          />
          <ul className="stack">
            {RUN_OUT_ORDER.map((ing) => ({ ing, r: d.run_out[ing] })).map(({ ing, r }) => (
              <li key={ing}>
                {INGREDIENTS[ing]} on hand (<Num tip={sourceOf(STOCK[ing], assumptions[STOCK[ing]])}>{whole(r.lbs_on_hand)} lb</Num>){' '}
                {r.run_out_week === null ? 'lasts past week 16.' : `runs out in week ${r.run_out_week}. After that you pay the new price.`}
              </li>
            ))}
            <li>The supplier&apos;s case price follows store prices from week {d.buy_price_change_week}.</li>
            {d.learning.status === 'computed' && (
              <li className="muted">
                Folders get faster with practice: from {whole(d.learning.week_1.fold_rate_per_hr)} to{' '}
                {whole(d.learning.week_16.fold_rate_per_hr)} dumplings an hour by week 16.{' '}
                {d.learning.week_16.hand_labor_per_dumpling < d.learning.week_1.hand_labor_per_dumpling
                  ? `That takes folding from ${money(d.learning.week_1.hand_labor_per_dumpling)} to ${money(d.learning.week_16.hand_labor_per_dumpling)} a dumpling.`
                  : "That doesn't make a dumpling cheaper here, because you pay for the whole shift either way."}
              </li>
            )}
          </ul>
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
