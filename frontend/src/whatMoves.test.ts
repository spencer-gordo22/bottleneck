// made-up values only
import { describe, expect, it } from 'vitest'
import { breakEven, movers, pricesAround, VOLUMES } from './whatMoves'

describe('what moves this answer', () => {
  it('changes one input at a time, and turns the weight adjustment off by matching the weights', () => {
    expect(movers(12, 3).map((m) => m.settings.map(([, config]) => config))).toEqual([
      [{ rent_energy_per_day: 20 }, { rent_energy_per_day: 45 }],
      [{}, { buy_dumpling_g: 12 }],
      [{ passthrough_pct: 0.3 }, { passthrough_pct: 0.9 }],
      [{ labor_mode: 'machine', operator_min_shift_hours: 0 }, { labor_mode: 'machine', operator_min_shift_hours: 3 }],
    ])
  })

  it('tries the menu price 10% either side, to the cent', () => {
    expect(pricesAround(2)).toEqual([1.8, 2.2])
    expect(pricesAround(1.33)).toEqual([1.2, 1.46])
    expect(pricesAround(0.001)).toEqual([0.01, 0.01]) // never free
  })

  it('says so when there is no break-even', () => {
    expect(breakEven(120.4)).toBe('120')
    expect(breakEven(null)).toBe('never')
  })

  it('sweeps whole volumes, low to high', () => {
    expect([VOLUMES[0], VOLUMES.at(-1)]).toEqual([10, 10000])
    expect(VOLUMES.every((q, i) => Number.isInteger(q) && (i === 0 || q > VOLUMES[i - 1]))).toBe(true)
  })
})
