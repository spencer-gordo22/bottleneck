// How much a price moved from one month to the next, kept apart from the chart.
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
