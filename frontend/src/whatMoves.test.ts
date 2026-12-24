// made-up values only
import { describe, expect, it } from 'vitest'
import { breakEven, movers, VOLUMES } from './whatMoves'

describe('what moves this answer', () => {
  it('changes one input at a time, and turns the weight adjustment off by matching the weights', () => {
    expect(movers(12).map((m) => m.settings.map(([, config]) => config))).toEqual([
      [{ rent_energy_per_day: 20 }, { rent_energy_per_day: 45 }],
      [{}, { buy_dumpling_g: 12 }],
      [{ passthrough_pct: 0.3 }, { passthrough_pct: 0.9 }],
    ])
  })

  it('says so when there is no break-even', () => {
    expect(breakEven(120.4)).toBe('about 120 a day')
    expect(breakEven(null)).toBe('no break-even up to 10,000 a day')
  })

  it('sweeps whole volumes, low to high', () => {
    expect([VOLUMES[0], VOLUMES.at(-1)]).toEqual([10, 10000])
    expect(VOLUMES.every((q, i) => Number.isInteger(q) && (i === 0 || q > VOLUMES[i - 1]))).toBe(true)
  })
})
