// Historical prices: how far each price has moved in a month, with your shock marked on it.
import { getPrices } from './api'
import { pctShort } from './format'
import { byMonth, changes, happened, percentile } from './moves'
import { Section } from './Section'
import { signed, type ShockPercents } from './shocks'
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
const MOST = 50 // as far as the sliders go (SLIDER in WhatIf.tsx)

const load = () => Promise.all(PRICES.map(async ({ key, id }) => {
  const { points } = await getPrices(id)
  const months = key === 'gas' ? byMonth(points) : points
  return { all: changes(months), years: [months[0], months.at(-1)].map((p) => p?.date.slice(0, 4)).join(' to ') }
}))

export function History({ shocks }: { /** as the sliders hold them */ shocks: ShockPercents }) {
  const prices = useLoad(load, 'prices') // once: they don't change while the page is open
  return (
    <Section id="history" title="Historical prices"
      about="How often a price moved this much from one month to the next. Your slider is a price change that stays. One that builds up over a year shows here as many small moves, so a big shock is less rare than it looks. Tails: 5% of the months are at or under the left one, 5% over the right one. A month without a reading is left out, not guessed.">
      {prices.error && <Problem what="load the historical prices" error={prices.error} />}
      {!prices.data && prices.loading && <Loading what="the historical prices" />}
      {prices.data && (
        <>
          <div className="histograms">
            {PRICES.map(({ key, id, what }, i) => {
              const { all, years } = prices.data![i]
              const [low, high] = [percentile(all, 5), percentile(all, 95)]
              const shock = shocks[key] || MOST
              return (
                <div key={key} className="stack">
                  <h3>{INGREDIENTS[key]}</h3>
                  {!all.length ? <p className="muted">Nothing to draw yet.</p> : (
                    <>
                      <p>
                        A {signed(shock)} shock{shocks[key] ? '' : ' (the most you can set)'} has happened in{' '}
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
    </Section>
  )
}
