// made-up values only
import { expect, it } from 'vitest'
import { bins, byMonth, changes, happened, percentile } from './moves'

const series = (points: Record<string, number>) => Object.entries(points).map(([date, value]) => ({ date, value }))

it('counts a change only between two neighbouring months, also over new year', () => {
  expect(changes(series({ '2029-11-01': 100, '2029-12-01': 110, '2030-01-01': 99, '2030-03-01': 200, '2030-04-01': 210 }))).toEqual([10, -10, 5]) // no february
  expect(changes([])).toEqual([])
  expect(changes(series({ '2030-01-01': 3 }))).toEqual([])
})

it('makes a weekly series monthly, only from months with every reading', () => {
  // mondays: january 2029 has 5 (from the 1st), february 4, march 4, april 5
  const weekly = series({
    '2029-01-22': 9, '2029-01-29': 9, // starts late
    '2029-02-05': 1, '2029-02-12': 2, '2029-02-19': 3, '2029-02-26': 6,
    '2029-03-05': 4, '2029-03-12': 4, '2029-03-19': 5, '2029-03-26': 5,
    '2029-04-02': 9, '2029-04-09': 9, '2029-04-16': 9, '2029-04-23': 9, // the 30th is still to come
  })
  expect(byMonth(weekly)).toEqual(series({ '2029-02-01': 3, '2029-03-01': 4.5 }))
  expect(changes(byMonth(weekly))).toEqual([50])
  expect(byMonth([...weekly, ...series({ '2029-04-30': 9 })]).at(-1)).toEqual({ date: '2029-04-01', value: 9 })
  expect(byMonth(weekly.filter((p) => p.date !== '2029-03-12'))).toEqual(series({ '2029-02-01': 3 })) // a gap in the middle
  expect(byMonth([])).toEqual([])
})

it('takes the 5th and 95th percentile by nearest rank', () => {
  const to = (n: number) => Array.from({ length: n }, (_, i) => n - i) // n down to 1
  expect([percentile(to(100), 5), percentile(to(100), 95)]).toEqual([5, 95])
  expect([percentile(to(30), 5), percentile(to(30), 95)]).toEqual([2, 29]) // the 1.5th and 28.5th, rounded up
  expect([percentile([7], 5), percentile([7], 95)]).toEqual([7, 7])
  expect(percentile([2, 1, 1, 1], 5)).toBe(1)
})

it('counts the months that moved at least as much, the same way', () => {
  const all = changes(series({ '2030-01-01': 1.1, '2030-02-01': 1.21, '2030-03-01': 1.331, '2030-04-01': 1.0648, '2030-05-01': 1.0648 }))
  expect(all).toEqual([10, 10, -20, 0]) // the first comes out as 9.999999999999986
  expect([5, 10, 15].map((shock) => happened(all, shock))).toEqual([2, 2, 0])
  expect([-15, -20, -25].map((shock) => happened(all, shock))).toEqual([1, 1, 0])
  expect(happened([], 50)).toBe(0)
})

it('puts every change in one bar, with empty ones where nothing happened', () => {
  // 30 wide, so bars of 1: 0.4 rounds to 0, an edge like 0.5 goes up
  const { step, bars } = bins([-10, -0.5, 0, 0.4, 0.5, 20])
  expect(step).toBe(1)
  expect(bars).toHaveLength(31)
  expect(bars.filter((b) => b.count)).toEqual([{ mid: -10, count: 1 }, { mid: 0, count: 3 }, { mid: 1, count: 1 }, { mid: 20, count: 1 }])
  expect(bins([3, 3])).toEqual({ step: 1, bars: [{ mid: 3, count: 2 }] })
})
