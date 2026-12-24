// made-up values only
import { describe, expect, it } from 'vitest'
import { linePath, ticks } from './scale'
import { blockedReason, breakEvenMove, headline, LABELS, lagFor, note, payback, phrase, plain, problem, showValue, sourceOf, stockFor } from './words'
import { ApiError } from './api'
import type { Summary } from './types'
import assumptions from '../../data/assumptions.json'

const keys = Object.keys(assumptions) // key names only

describe('plain words', () => {
  it('has a label for every setting in assumptions.json', () => {
    expect(keys.filter((k) => !(k in LABELS))).toEqual([])
  })

  it('swaps setting names in server messages', () => {
    expect(plain('pork share 0.3 is below min_pork_share 0.4')).toBe("pork share 0.3 is below least pork you'll allow in the filling 0.4")
    expect(plain('already in make mode')).toBe('already in make mode')
    expect(plain("role 'prep_cook' may not do this")).toBe("role 'prep cook' may not do this")
  })

  it('shows every value with its unit', () => {
    expect(showValue({ value: 12.5, unit: 'USD/hr' })).toBe('$12.50 an hour')
    expect(showValue({ value: 0.25, unit: 'fraction' })).toBe('25%')
    expect(showValue({ value: 3, unit: 'g/dumpling' })).toBe('3 g per dumpling')
    expect(showValue({ value: [1, 2], unit: 'orders/hour, list' })).toBe('1, 2 orders an hour')
    expect(showValue({ value: null, unit: 'lb' })).toBe('not filled in yet')
  })

  it('says where a number comes from', () => {
    const a = { value: 9, unit: 'lb', kind: 'sourced' as const, source: 'https://example.test', note: '' }
    expect(sourceOf('inventory_pork_lbs', a)).toBe('pork on hand: 9 lb. Source: https://example.test')
    expect(sourceOf('inventory_pork_lbs', { ...a, kind: 'assumed', source: 'a guess' })).toContain('Your choice: a guess')
  })

  it('explains a server that cannot be reached', () => {
    expect(problem(new ApiError('could not reach the server: x', 0))).toMatch(/Can't reach/)
    expect(problem(new ApiError('qty_per_day is null', 400))).toBe('dumplings a day is null')
  })
})

const base: Summary = {
  ok: true, mode: null, labor_mode: 'hand', make_per_dumpling: 0.3, buy_per_dumpling: 0.4,
  cheaper: 'make', break_even_qty: 50.4, bottleneck: 'fold', missing: [], fold: 'hand', break_even_fold: 'hand',
  hand: { make_per_dumpling: 0.3, cheaper: 'make', break_even_qty: 50.4, missing: [] },
}

describe('headline', () => {
  const m = { ...base, fold: 'machine' as const, break_even_fold: 'machine' as const,
    hand: { ...base.hand, cheaper: 'buy' as const, break_even_qty: 120.6 } }
  it('says where the machine and folding by hand beat buying, from the numbers now', () => {
    expect(headline(m, 80)).toEqual(['Machine wins above 50 a day.', 'By hand, buying wins until 121.'])
    expect(headline({ ...m, cheaper: 'buy' }, 20)).toEqual(headline(m, 80)) // the side you are on doesn't change where they cross
    expect(headline({ ...m, cheaper: 'tie' }, 50)).toEqual(headline(m, 80))
  })
  it('leaves the machine out when folding by hand is the way that beats buying first', () => {
    expect(headline(base, 80)).toEqual(['By hand, buying wins until 50.'])
    expect(headline({ ...m, break_even_fold: 'hand' }, 80)).toEqual(['By hand, buying wins until 121.'])
  })
  it('turns around when making is the cheaper side at low volumes', () => {
    expect(headline({ ...m, hand: { ...m.hand, cheaper: 'make' } }, 20)).toEqual(['Machine wins below 50 a day.', 'By hand, buying wins above 121.'])
  })
  it('says so when they never cross', () => {
    const never = { ...m, break_even_qty: null, break_even_fold: null, hand: { ...m.hand, break_even_qty: null } }
    expect(headline(never, 80)).toEqual(['Machine wins at any volume.', 'By hand, buying wins at any volume.'])
    expect(headline({ ...never, cheaper: 'buy' }, 80)[0]).toBe('Machine loses to buying at any volume.')
  })
  it('lists what is missing in plain words', () => {
    expect(headline({ ...base, cheaper: null, missing: ['qty_per_day', 'wage_hr'] }, null)).toEqual([
      'Fill in dumplings a day, hourly pay for a folder to see whether making or buying is cheaper.'])
    expect(headline({ ...m, hand: { ...m.hand, cheaper: null, missing: ['min_shift_hours'] } }, 80)[1]).toBe(
      'By hand, fill in shortest shift a folder is paid for to compare.')
  })
})

describe('price shocks', () => {
  it('says where the break-even moves', () => {
    expect(breakEvenMove('hand', { before: 120.4, after: 99.6 }, true)).toBe('Break-even by hand moves from 120 to 100 a day.')
    expect(breakEvenMove('machine', { before: 120.4, after: null }, true)).toBe('Break-even by machine moves from 120 to none.')
    expect(breakEvenMove('hand', { before: null, after: 50 }, true)).toBe('Break-even by hand moves from none to 50 a day.')
    expect(breakEvenMove('hand', { before: 120.4, after: 120.1 }, true)).toBe('Break-even by hand stays at 120 a day.')
    expect(breakEvenMove('hand', { before: 120.4, after: 120.4 }, false)).toBe('Move a slider: break-even by hand is 120 a day now.')
  })

  it('says how long stock and the supplier hold it off', () => {
    expect([0, 0.3, 0.999, 1.6, Infinity].map(stockFor)).toEqual(['No stock', 'Less than a week of stock', 'A week of stock', '2 weeks of stock', 'No stock'])
    expect([0, 1, 3].map(lagFor)).toEqual(['right away', 'after a month', 'after 3 months'])
  })
})

describe('payback', () => {
  it('says when a folding machine beats folding by hand', () => {
    expect(payback({ qty: 193.75, missing: [] })).toMatch(/^A folding machine pays for itself at 194 dumplings a day. Below that, folding by hand costs less\./)
    expect(payback({ qty: 0, missing: [] })).toMatch(/^A folding machine pays for itself from the first dumpling a day/)
    expect(payback({ qty: null, missing: [] })).toMatch(/wouldn't pay for itself/)
    expect(payback({ qty: null, missing: ['machine_price'] })).toBe('Fill in price of a folding machine to see when a folding machine pays for itself.')
  })
})

describe('roles', () => {
  it('greys out what a role may not do', () => {
    expect(blockedReason('buy_machine', 'prep_cook')).toBe('Only the owner can do this.')
    expect(blockedReason('order_supplies', 'prep_cook')).toBe('Only the owner or kitchen manager can do this.')
    expect(blockedReason('propose_change', 'prep_cook')).toBeNull()
    expect(blockedReason('buy_machine', null)).toMatch(/Pick your role/)
  })
})

describe('chart helpers', () => {
  it('makes round ticks', () => {
    expect(ticks(0, 1)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1])
    expect(ticks(10, 400, 6)).toEqual([100, 200, 300, 400])
    expect(ticks(0, 0.54, 5, true)).toEqual([0, 0.2, 0.4, 0.6]) // the top line fits under the last tick
  })
  it('breaks the line at a missing value', () => {
    const id = (n: number) => n
    expect(linePath([{ x: 1, y: 1 }, { x: 2, y: null }, { x: 3, y: 3 }, { x: 4, y: 4 }], id, id)).toBe('M1.0,1.0M3.0,3.0L4.0,4.0')
  })
})

describe('notes', () => {
  it('turns cost model notes into plain words', () => {
    expect(note('no ingredient move has passed through yet (2030-01 is not after 2030-03)')).toBe(
      "The supplier's case price hasn't followed store prices yet: your case price is from March 2030, and the store prices it follows only go up to January 2030.",
    )
    expect(note('2030-02: no fred data for APU0000FD4101, APU0000701111, skipped (not filled)')).toBe(
      'There are no store prices for pork, flour in February 2030, so that month is skipped, not guessed.',
    )
    expect(note('2030-02: no fred data for WPU01130211, passthrough left blank')).toMatch(/cabbage in February 2030.*passes on/)
  })
})

describe('decision phrases', () => {
  it('describes each decision in plain words', () => {
    expect(phrase('order_supplies', { ingredient: 'flour', lbs: 3 })).toBe('Order 3 lb of flour')
    expect(phrase('switch_mode', { to: 'buy' })).toBe('Switch to buying')
    expect(phrase('change_recipe', { pork_g: 2, cabbage_g: 4 })).toBe('Change the recipe: pork 2 g, cabbage 4 g')
    expect(phrase('respond_to_shock', { shocks: { pork: 0.1, gas: 0 }, response: 'raise_menu_price', menu_price_per_dumpling: 2 })).toBe(
      'Respond to pork +10%: raise the menu price to $2.00',
    )
    expect(phrase('propose_change', { action: 'buy_machine', inputs: {} })).toBe('Suggest: buy a folding machine')
  })
})
