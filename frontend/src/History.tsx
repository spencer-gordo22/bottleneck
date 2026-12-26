// Historical prices: how far each price has moved in a month, with your shock marked on it.
import { useId, type ReactNode } from 'react'
import { getPrices } from './api'
import { pctShort } from './format'
import { bins, byMonth, changes, happened, percentile } from './moves'
import { ticks } from './scale'
import { Section } from './Section'
import { signed, SLIDER, type ShockPercents } from './shocks'
import { Source } from './Source'
import type { PriceSeriesId, ShockInput } from './types'
import { Loading, Problem } from './ui'
import { useLoad } from './useLoad'
import { INGREDIENTS } from './words'

const PRICES: { key: ShockInput; id: PriceSeriesId; what: string }[] = [
  { key: 'pork', id: 'APU0000FD4101', what: 'Pork in US stores, a pound.' },
  { key: 'flour', id: 'APU0000701111', what: 'White flour in US stores, a pound.' },
  { key: 'cabbage', id: 'WPU01130211', what: 'An index of what US farms get for cabbage, not a store price. Farm prices jump more.' },
  { key: 'gas', id: 'GASREGW', what: 'Regular gas in the US, a gallon. It comes weekly: a month is the average of its weeks, and one with a week missing is left out.' },
]

const load = () => Promise.all(PRICES.map(async ({ key, id }) => {
  const { points } = await getPrices(id)
  const months = key === 'gas' ? byMonth(points) : points
  return { all: changes(months), years: [months[0], months.at(-1)].map((p) => p?.date.slice(0, 4)).join(' to ') }
}))

/** 3.54 -> +3.5% */
const by = (n: number) => `${n > 0 ? '+' : ''}${pctShort(n / 100)}`

const W = 360
const H = 200
const PAD = { left: 28, right: 4, top: 48, bottom: 24 }
const OUTSIDE = 24 // room on both sides for a shock bigger than every month, so the bars keep their size

function Histogram({ name, all, low, high, shock }: { name: string; all: number[]; low: number; high: number; shock: number }) {
  const hatch = useId()
  const { step, bars } = bins(all)
  const [x0, x1] = [bars[0].mid - step / 2, bars[bars.length - 1].mid + step / 2]
  const [left, right, floor] = [PAD.left + OUTSIDE, W - PAD.right - OUTSIDE, H - PAD.bottom]
  const sx = (x: number) => left + ((x - x0) / (x1 - x0)) * (right - left)
  const yTicks = ticks(0, Math.max(...bars.map((b) => b.count)), 4, true)
  const tall = (count: number) => (count / yTicks[yTicks.length - 1]) * (floor - PAD.top)
  const wide = (right - left) / bars.length
  const at = shock < x0 ? left - OUTSIDE / 2 : shock > x1 ? right + OUTSIDE / 2 : sx(shock)
  const yours = `${shock < x0 ? '← ' : ''}your shock ${signed(shock)}${shock > x1 ? ' →' : ''}`

  return (
    <div className="chart histogram">
      <svg viewBox={`0 0 ${W} ${H}`} role="img"
        aria-label={`${name}, change from one month to the next: 9 in 10 months were between ${by(low)} and ${by(high)}, your shock is ${signed(shock)}`}>
        <pattern id={hatch} width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <rect className="gap" width={2.5} height={5} />
        </pattern>
        {/* one month among hundreds still shows */}
        {bars.map((b) => b.count > 0 && (
          <rect key={b.mid} className="months" x={sx(b.mid - step / 2) + 1} width={wide - 2} y={floor - Math.max(2, tall(b.count))} height={Math.max(2, tall(b.count))} />
        ))}
        <rect fill={`url(#${hatch})`} x={left} width={sx(low) - left} y={PAD.top} height={floor - PAD.top} />
        <rect fill={`url(#${hatch})`} x={sx(high)} width={right - sx(high)} y={PAD.top} height={floor - PAD.top} />
        {yTicks.map((t) => (
          <g key={t}>
            <line className="grid" x1={left} x2={right} y1={floor - tall(t)} y2={floor - tall(t)} />
            <text className="axis" x={PAD.left - 4} y={floor - tall(t) + 4} textAnchor="end">{t}</text>
          </g>
        ))}
        {ticks(x0, x1, 7).map((t) => (
          <text key={t} className="axis" x={sx(t)} y={H - 6} textAnchor="middle">{by(t)}</text>
        ))}
        {[low, high].map((t) => <line key={t} className="marker" x1={sx(t)} x2={sx(t)} y1={16} y2={floor} />)}
        <path className="yours ring" d={`M${at},${PAD.top}V${floor}`} />
        <path className="yours" d={`M${at},${PAD.top}V${floor}`} />
        <rect className="handle" x={at - 4} y={PAD.top - 12} width={8} height={12} />
        <text className="marker-label" x={sx(low)} y={12} textAnchor="end">tail {by(low)}</text>
        <text className="marker-label" x={sx(high)} y={12}>tail {by(high)}</text>
        <text className="marker-label mine" x={at} y={PAD.top - 17} textAnchor={at < W / 4 ? 'start' : at > (W * 3) / 4 ? 'end' : 'middle'}>{yours}</text>
        {bars.map((b) => (
          <rect key={b.mid} fill="transparent" x={sx(b.mid - step / 2)} width={wide} y={PAD.top} height={floor - PAD.top}>
            <title>{`${by(b.mid - step / 2)} to ${by(b.mid + step / 2)}: ${b.count} ${b.count === 1 ? 'month' : 'months'}`}</title>
          </rect>
        ))}
      </svg>
    </div>
  )
}

/** children go under the charts */
export function History({ shocks, children }: { /** as the sliders hold them */ shocks: ShockPercents; children?: ReactNode }) {
  const prices = useLoad(load, 'prices') // once: they don't change while the page is open
  return (
    <Section id="history" title="Historical prices"
      about="How often a price moved this much from one month to the next. A change that builds up over a year shows here as many small moves, so a big shock is less rare than it looks. Tails: 5% of the months are at or under the left one, 5% over the right one. A month without a reading is left out, not guessed.">
      {prices.error && <Problem what="load the historical prices" error={prices.error} />}
      {!prices.data && prices.loading && <Loading what="the historical prices" />}
      {prices.data && (
        <>
          <p>+50% here is a jump in one month. On your sliders it is a change that lasts.</p>
          <p className="muted histogram-key">
            <span><i className="months" /> months, by price change</span>
            <span><i className="months tail" /> tails, the 5% at each end</span>
            <span><i className="handle" /> your shock</span>
          </p>
          <div className="histograms">
            {PRICES.map(({ key, id, what }, i) => {
              const { all, years } = prices.data![i]
              const [low, high] = [percentile(all, 5), percentile(all, 95)]
              const shock = shocks[key] || SLIDER.max
              return (
                <div key={key} className="stack">
                  <h3>{INGREDIENTS[key]}</h3>
                  {!all.length ? <p className="muted">Nothing to draw yet.</p> : (
                    <>
                      <Histogram name={INGREDIENTS[key]} all={all} low={low} high={high} shock={shocks[key]} />
                      <p>
                        A {signed(shock)} move in one month{shocks[key] ? '' : ' (the most you can set)'} has happened in{' '}
                        <Source tip={`Months when the price ${shock < 0 ? 'fell' : 'rose'} at least ${pctShort(Math.abs(shock) / 100)} from the month before, ${years}. ${what}\nhttps://fred.stlouisfed.org/series/${id}`}>
                          {happened(all, shock)} of {all.length} months
                        </Source>
                        : {shock < low || shock > high ? 'a tail' : 'inside the usual range'}.
                      </p>
                    </>
                  )}
                </div>
              )
            })}
          </div>
        </>
      )}
      {children}
    </Section>
  )
}
