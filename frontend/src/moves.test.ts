// made-up values only
import { expect, it } from 'vitest'
import { byMonth, changes } from './moves'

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
