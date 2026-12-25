// How much a price moved from one month to the next, kept apart from the chart.
import { ticks } from './scale'
import type { PricePoint } from './types'

/** a weekly series by month: the average of its readings. a month missing one is left out: the first, one still running, one with a gap */
export function byMonth(weekly: PricePoint[]): PricePoint[] {
  const months = new Map<string, PricePoint[]>()
  for (const p of weekly) months.set(p.date.slice(0, 7), [...(months.get(p.date.slice(0, 7)) ?? []), p])
  return [...months].flatMap(([ym, readings]) => {
    const [y, m, day] = readings[0].date.split('-').map(Number)
    const weeks = Math.ceil((new Date(y, m, 0).getDate() - ((day - 1) % 7)) / 7) // how often this weekday comes in the month
    return readings.length === weeks ? [{ date: `${ym}-01`, value: readings.reduce((sum, p) => sum + p.value, 0) / weeks }] : []
  })
}

const nth = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7))

/** % from each month to the next one. a month without a reading is never filled in, so it has no change and neither has the one after */
export const changes = (monthly: PricePoint[]): number[] =>
  monthly.flatMap((p, i) =>
    i > 0 && nth(p.date) - nth(monthly[i - 1].date) === 1
      ? [Number(((p.value / monthly[i - 1].value - 1) * 100).toFixed(6))] // so 5% isn't 4.999999999999
      : [])

/** nearest rank: sorted, the first one with at least p% of them at or under it. so always a change that really happened */
export const percentile = (all: number[], p: number) => [...all].sort((a, b) => a - b)[Math.ceil((all.length * p) / 100) - 1]

/** in how many months the price moved at least this much: up for a plus, down for a minus */
export const happened = (all: number[], shock: number) => all.filter((c) => (shock < 0 ? c <= shock : c >= shock)).length

/** side by side bars of one round width, up to about 30, one of them around no change. on the edge of two it counts in the higher one */
export function bins(all: number[]): { step: number; bars: { mid: number; count: number }[] } {
  const [lo, hi] = [Math.min(...all), Math.max(...all)]
  const [a, b] = ticks(lo, hi, 30)
  const step = b - a || 1 // all the same: one bar
  const bar = (c: number) => Math.round(c / step)
  const bars = Array.from({ length: bar(hi) - bar(lo) + 1 }, (_, i) => ({ mid: (bar(lo) + i) * step, count: 0 }))
  for (const c of all) bars[bar(c) - bar(lo)].count++
  return { step, bars }
}
