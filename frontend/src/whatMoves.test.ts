// made-up values only
import { describe, expect, it } from 'vitest'
import { breakEven, lowest, movers, pricesAround } from './whatMoves'

describe('what moves this answer', () => {
  it('changes one input at a time, and turns the weight adjustment off by matching the weights', () => {
    expect(movers(12, 3, null).map((m) => m.settings.map(([, config]) => config))).toEqual([
      [{ rent_energy_per_day: 20 }, { rent_energy_per_day: 45 }],
      [{}, { buy_dumpling_g: 12 }],
      [{ passthrough_pct: 0.3 }, { passthrough_pct: 0.9 }],
      [{ labor_mode: 'machine', operator_min_shift_hours: 0 }, { labor_mode: 'machine', operator_min_shift_hours: 3 }],
      [{ labor_mode: 'machine', prep_cleanup_minutes_per_day: 0 }, { labor_mode: 'machine', prep_cleanup_minutes_per_day: 60 }],
    ])
  })

  it('says which plan wins with the operator on a hand folder’s shift', () => {
    const about = (...of: Parameters<typeof movers>) => movers(...of).find((m) => m.name === 'Operator pay')!.about
    expect(about(12, 3, { best: 'buy', qty_per_day: 90 })).toBe(
      "the machine operator is existing staff, paid by the minute (my choice). With a hand folder's 3-hour minimum, frozen wins at 90 a day")
    expect(about(12, 3, { best: 'machine', qty_per_day: 1500 })).toContain('the machine still wins at 1,500 a day')
    expect(about(12, 3, null)).toMatch(/\(my choice\)$/) // not worked out yet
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

  it("takes the way that breaks even first, or only the machine's", () => {
    expect([{ hand: 90, machine: 50 }, { hand: 50, machine: 90 }, { hand: null, machine: 90 }, { hand: 90, machine: null }, { hand: null, machine: null }]
      .map((x) => [lowest(x, false), lowest(x, true)])).toEqual([[50, 50], [50, 90], [90, 90], [90, null], [null, null]])
  })
})
