// made-up values only
import { describe, expect, it } from 'vitest'
import { linePath, ticks, volumes } from './scale'
import { blockedReason, breakEvenMove, LABELS, lagFor, movedPrices, NAMES, note, operatorNote, origin, payback, phrase, plain, problem, shockLines, shown, showValue, sourceOf, speedNote, stockFor, what, whereFrom } from './words'
import { ApiError } from './api'
import type { Decision, Method, OptimizeResult } from './types'
import assumptions from '../../data/assumptions.json'

const keys = Object.keys(assumptions) // key names only

describe('plain words', () => {
  it('has a label for every setting in assumptions.json', () => {
    expect(keys.filter((k) => !(k in LABELS))).toEqual([])
  })

  it('has a short name of its own for every one of them too', () => {
    expect(keys.filter((k) => !(k in NAMES))).toEqual([])
    expect(new Set(keys.map((k) => NAMES[k])).size).toBe(keys.length)
    expect(Object.values(NAMES).filter((name) => name.split(' ').length > 4 || name !== name.toLowerCase())).toEqual([])
  })

  it('swaps setting names in server messages', () => {
    expect(plain('pork share 0.3 is below min_pork_share 0.4')).toBe("pork share 0.3 is below least pork you'll allow in the filling 0.4")
    expect(plain('pork_g is below min_pork_share', NAMES)).toBe('pork each is below least pork allowed')
    expect(plain('already in make mode')).toBe('already in make mode')
    expect(plain("role 'prep_cook' may not do this")).toBe("role 'prep cook' may not do this")
    expect(plain('pork_g, read at https://example.test/pork_g_price')).toBe(`${LABELS.pork_g}, read at https://example.test/pork_g_price`)
  })

  it('shows every value with its unit', () => {
    expect(showValue({ value: 12.5, unit: 'USD/hr' })).toBe('$12.50 an hour')
    for (const unit of ['fraction', 'share of all filling'])
      expect([0.25, 0.125, 0.7].map((value) => showValue({ value, unit }))).toEqual(['25%', '12.5%', '70%'])
    expect(showValue({ value: 3, unit: 'g/dumpling' })).toBe('3 g per dumpling')
    expect(showValue({ value: [1, 2], unit: 'orders/hour, list' })).toBe('1, 2 orders an hour')
    expect([1, 2].map((value) => showValue({ value, unit: 'months' }))).toEqual(['1 month', '2 months'])
    expect(['hours/day', 'min/order', 'deliveries/week', 'lb'].map((unit) => showValue({ value: 1, unit }))).toEqual(
      ['1 hour a day', '1 minute an order', '1 a week', '1 lb'])
    expect(showValue({ value: null, unit: 'lb' })).toBe('not filled in yet')
  })

  it('shows them shorter outside the ontology, and never untrue', () => {
    const all = (unit: string, ...values: number[]) => values.map((value) => shown({ value, unit }))
    expect(all('USD/hr', 12.5, 123.4)).toEqual(['$12.50 per hour', '$123 per hour'])
    expect(all('USD/lb', 0.286, 0.004)).toEqual(['$0.29 a lb', '$0.004 a lb'])
    expect(all('g/dumpling', 14.75, 3, 0.04)).toEqual(['14.8 g', '3 g', '0.04 g'])
    expect(all('share of all filling', 0.35, 0.125)).toEqual(['35%', '12.5%'])
    expect(all('fraction', 0.35, 0.07, 0.125, 0.004, 0)).toEqual(['35%', '7%', '12.5%', '0.4%', '0%'])
    expect(all('hours/day', 1, 2, 0.5, 1.5, 0.01)).toEqual(['1 hour a day', '2 hours a day', '30 minutes a day', '90 minutes a day', '36 seconds a day'])
    expect(all('min/order', 1, 0.3)).toEqual(['1 minute an order', '18 seconds an order'])
    expect(all('dumplings/day', 1234)).toEqual(['1,234']) // its name says a day
    expect(all('deliveries/week', 1, 2.5)).toEqual(['1 a week', '2.5 a week'])
    expect(shown({ value: '2030-02', unit: 'YYYY-MM' })).toBe('February 2030')
    expect(shown({ value: [1, 2], unit: 'orders/hour, list' })).toBe('1, 2')
    expect(shown({ value: null, unit: 'lb' })).toBe('not filled in yet')
  })

  it('says how fast the listings are and how slow one has to be to lose, in every state', () => {
    const speeds = Object.fromEntries([['machine_slowest_rate_per_hr', 1100], ['machine_rate_per_hr', 3000]].map(([k, value]) => [k, { value, unit: '', kind: 'sourced' as const, source: '', note: '' }]))
    const says = (rate: number | null, runner_up: Method = 'buy', config = {}) => speedNote(speeds, config, { runner_up, flips: { machine_rate_per_hr: rate } } as OptimizeResult)
    const listings = "listings say 1,100 to 3,000 an hour; we use Wenming's 3,000."
    expect(says(40.2)).toBe(`${listings} Frozen only wins under 41 an hour, so even the slowest listing wins easily.`)
    expect(says(1234.5, 'hand')).toBe(`${listings} Folding by hand only wins if the machine does under 1,235 an hour.`)
    expect([says(548.9), says(549)].map((s) => s.includes('easily'))).toEqual([true, false]) // under half of the slowest, as shown
    expect([says(null), says(0.5), speedNote(speeds, {}, null)]).toEqual([listings, listings, listings]) // nothing to lose to, or no plan yet
    expect(says(40.2, 'buy', { machine_rate_per_hr: 1500.5 })).toBe('listings say 1,100 to 3,000 an hour; you set 1,500.5. Frozen only wins under 41 an hour, so even the slowest listing wins easily.')
    expect([speedNote({}, {}, null), speedNote({ ...speeds, machine_slowest_rate_per_hr: { ...speeds.machine_rate_per_hr, value: null } }, {}, null)]).toEqual(['', ''])
  })

  it.each([
    ['machine', 'buy', 'Machine wins only if the operator is existing staff paid by the minute. On a 3-hour minimum like the folder, buy frozen.'],
    ['machine', 'hand', 'Machine wins only if the operator is existing staff paid by the minute. On a 3-hour minimum like the folder, make by hand.'],
    ['machine', 'mixed', 'Machine wins only if the operator is existing staff paid by the minute. On a 3-hour minimum like the folder, mix hand and machine.'],
    ['mixed', 'buy', 'Mixed wins only if the operator is existing staff paid by the minute. On a 3-hour minimum like the folder, buy frozen.'],
    ['mixed', 'hand', 'Mixed wins only if the operator is existing staff paid by the minute. On a 3-hour minimum like the folder, make by hand.'],
    ['mixed', 'machine', 'Mixed wins only if the operator is existing staff paid by the minute. On a 3-hour minimum like the folder, make with a machine.'],
    ['machine', 'machine', 'Machine wins even with the operator on a 3-hour minimum like the folder.'],
    ['mixed', 'mixed', 'Mixed wins even with the operator on a 3-hour minimum like the folder.'],
    ['buy', 'buy', "Frozen wins however the machine's operator is paid."],
    ['hand', 'hand', "Hand wins however the machine's operator is paid."], // frozen or by hand never loses to a dearer operator
  ] as const)("says what the operator's pay does to the cheapest plan: %s, then %s on a shift", (by_minute, on_shift, says) => {
    expect(operatorNote({ by_minute, on_shift, shift_hours: 3 })).toBe(says)
    expect(operatorNote({ by_minute, on_shift, shift_hours: 8 })).toBe(says.replace('a 3-hour', 'an 8-hour'))
  })

  it('writes what you order with commas', () => {
    expect(phrase('order_supplies', { lbs: 1234.5, ingredient: 'pork' })).toBe('Order 1,234.5 lb of pork')
    expect(phrase('change_recipe', { pork_g: 1234, cabbage_g: 5.5 })).toBe('Change the recipe: pork 1,234 g, cabbage 5.5 g')
  })

  it('lists the prices that were moved', () => {
    expect(movedPrices({ pork: 0 })).toBe('')
    expect(movedPrices({ pork: -15, flour: 0, fuel: 50 })).toMatch(/^pork .15%, fuel [+]50%$/)
  })

  it('says where a number comes from', () => {
    expect(whereFrom({ kind: 'decided', source: 'decision #1' })).toBe('Set by decision #1')
    const a = { value: 9, unit: 'lb', kind: 'sourced' as const, source: 'https://example.test', note: '' }
    expect(sourceOf('inventory_pork_lbs', a)).toBe('Pork on hand: 9 lb. Source: https://example.test')
    expect(sourceOf('inventory_pork_lbs', { ...a, kind: 'assumed', source: 'a guess' })).toContain('My choice: a guess')
    expect(sourceOf('inventory_pork_lbs', { ...a, kind: 'assumed', source: 'my choice: enough for a week' })).toMatch(/\. My choice: enough for a week$/)
    expect(sourceOf('inventory_pork_lbs', { ...a, kind: 'assumed', source: 'my choice: pork_g x qty_per_day' })).toMatch(/\. My choice: pork each x dumplings a day$/)
    expect(whereFrom({ kind: 'assumed', source: 'pork_g x 2' })).toBe('My choice: pork in each dumpling x 2') // the ontology's words
  })

  it('says who set a number: the shop, a decision or you', () => {
    const list = { folders: { value: 2, unit: 'count', kind: 'assumed' as const, source: 'a guess', note: '' } }
    expect(origin('folders', list, {}, false)).toBe('People folding: 2. My choice: a guess')
    expect(origin('folders', list, { folders: 3 }, false)).toBe('People folding: 3. Set by a decision.')
    expect(origin('folders', list, {}, true)).toBe("People folding: you changed this. Your shop's own is 2. My choice: a guess")
  })

  it('explains a server that cannot be reached', () => {
    expect(problem(new ApiError('could not reach the server: x', 0))).toMatch(/Can't reach/)
    expect(problem(new ApiError('request failed: 503', 503))).toMatch(/Can't reach/)
    expect(problem(new ApiError('qty_per_day is null', 400))).toBe('Dumplings a day is null.')
    expect(problem(new ApiError('lbs must be a number', 400))).toBe('Pounds must be a number.')
    expect(problem(new ApiError('Wait 5 s and try again.', 429))).toBe('Wait 5 s and try again.')
  })
})

describe('price shocks', () => {
  it('says where the break-even moves', () => {
    expect(breakEvenMove('hand', { before: 120.4, after: 99.6 }, true)).toBe('Hand break-even: 120 → 100 a day')
    expect(breakEvenMove('machine', { before: 120.4, after: null }, true)).toBe('Machine break-even: 120 → never')
    expect(breakEvenMove('hand', { before: null, after: 50 }, true)).toBe('Hand break-even: never → 50 a day')
    expect(breakEvenMove('hand', { before: 120.4, after: 120.1 }, true)).toBe('Hand break-even: 120 a day, no change')
    expect(breakEvenMove('hand', { before: 120.4, after: 120.4 }, false)).toBe('Hand break-even: 120 a day')
  })

  it('says what the shock does to the cheapest plan', () => {
    const p = { best: 'machine', best_today: 'machine', full_hit_week: 6, headroom_pct: null } as OptimizeResult
    expect(shockLines(p)).toEqual(['Cheapest plan stays: make with a machine.', 'Full effect in week 6.', "Today's cheapest plan holds, even at +200%."])
    expect(shockLines({ ...p, best: 'buy', full_hit_week: 1, headroom_pct: 35 })).toEqual(['Switch to: buy frozen.', 'Full effect right away.', "Today's cheapest plan loses at +35% on all six prices."])
    expect(shockLines({ ...p, headroom_pct: -20 })[2]).toBe("Today's cheapest plan loses at −20% on all six prices.")
    expect(shockLines({ ...p, full_hit_week: null })).toEqual([]) // no shock
  })

  it('says how long stock and the supplier hold it off', () => {
    expect([0, 0.3, 0.999, 1.6, Infinity].map(stockFor)).toEqual(['No stock', 'Under a week of stock', '1 week of stock', '2 weeks of stock', 'No stock'])
    expect([0, 1, 3, NaN].map(lagFor)).toEqual(['no supplier delay', '1-month supplier delay', '3-month supplier delay', 'n/a-month supplier delay'])
  })
})

describe('payback', () => {
  it('says when a folding machine beats folding by hand', () => {
    expect(payback({ qty: 193.75, until: null, again: null, missing: [] })).toBe('The machine pays off from 194 dumplings a day. Below that, folding by hand is cheaper.')
    expect(payback({ qty: 0, until: null, again: null, missing: [] })).toMatch(/cheaper than folding by hand from the first dumpling/)
    expect(payback({ qty: 0, until: 1234.5, again: null, missing: [] })).toMatch(/first dumpling\. From 1,235 a day, folding by hand is cheaper\.$/)
    expect(payback({ qty: 50, until: 239, again: 1306.6, missing: [] })).toMatch(/Below that, folding by hand is cheaper\. From 239 to 1,307 a day, folding by hand is cheaper\.$/)
    expect(payback({ qty: null, until: null, again: null, missing: [] })).toMatch(/never gets cheaper/)
    expect(payback({ qty: null, until: null, again: null, missing: ['machine_price'] })).toBe('Fill in machine price to see when the machine pays off.')
  })
})

describe('roles', () => {
  it('greys out what a role may not do', () => {
    expect(blockedReason('buy_machine', 'prep_cook')).toBe('Only the owner can do this.')
    expect(blockedReason('order_supplies', 'prep_cook')).toBe('Only the owner or kitchen manager can do this.')
    expect(blockedReason('propose_change', 'prep_cook')).toBeNull()
    expect((['owner', 'kitchen_manager', 'prep_cook'] as const).map((r) => blockedReason('approve', r))).toEqual([null, 'Only the owner can do this.', 'Only the owner can do this.'])
    expect(blockedReason('buy_machine', null)).toMatch(/Pick your role/)
  })
})

describe('chart helpers', () => {
  it('makes round ticks', () => {
    expect(ticks(0, 1)).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1])
    expect(ticks(10, 400, 6)).toEqual([100, 200, 300, 400])
    expect(ticks(0, 0.54, 5, true)).toEqual([0, 0.2, 0.4, 0.6]) // the top line fits under the last tick
  })
  it('reaches every break-even at any volume, with a point either side of it', () => {
    for (const qty of [1, 200, 2000, null]) {
      const v = volumes(qty, [40.3, 120.7, null])
      expect(v).toEqual([...new Set(v)].sort((a, b) => a - b))
      expect(v[0]).toBeLessThan(40)
      expect(v).toEqual(expect.arrayContaining([40, 41, 120, 121, Math.max(2 * (qty ?? 200), 241)]))
    }
    expect(volumes(null, [null])[0]).toBe(50) // 400 / 8
  })
  it('breaks the line at a missing value', () => {
    const id = (n: number) => n
    expect(linePath([{ x: 1, y: 1 }, { x: 2, y: null }, { x: 3, y: 3 }, { x: 4, y: 4 }], id, id)).toBe('M1.0,1.0M3.0,3.0L4.0,4.0')
  })
})

describe('notes', () => {
  it('turns cost model notes into plain words', () => {
    expect(note('no ingredient move has passed through yet (2030-01 is not after 2030-03)')).toBe(
      "Your case price is from March 2030. The supplier hasn't passed on newer store prices yet.",
    )
    expect(note('2030-02: no fred data for APU0000FD4101, APU0000701111, skipped (not filled)')).toBe(
      'No store prices for pork, flour in February 2030. That month is skipped, not guessed.',
    )
    expect(note('2030-02: no fred data for WPU01130211, passthrough left blank')).toBe("No store prices for cabbage in February 2030, so frozen can't be priced.")
  })
})

describe('decision phrases', () => {
  it('describes each decision in plain words', () => {
    expect(phrase('order_supplies', { ingredient: 'flour', lbs: 3 })).toBe('Order 3 lb of flour')
    expect(phrase('switch_mode', { to: 'buy' })).toBe('Switch to buying')
    expect(phrase('change_recipe', { pork_g: 2, cabbage_g: 4 })).toBe('Change the recipe: pork 2 g, cabbage 4 g')
    expect(phrase('change_rule', { min_pork_share: 0.4 })).toBe('Change the pork rule to at least 40%')
    expect(phrase('propose_change', { action: 'change_rule', inputs: { min_pork_share: 0.375 } })).toBe('Suggest: change the pork rule to at least 37.5%')
    expect(phrase('respond_to_shock', { shocks: { pork: 0.1, gas: 0 }, response: 'raise_menu_price', menu_price_per_dumpling: 2 })).toBe(
      'Respond to pork +10%: raise the menu price to $2.00',
    )
    expect(phrase('respond_to_shock', { shocks: { pork: 0 }, response: 'switch_mode', to: 'buy' })).toBe('Switch to buying') // nothing moved
    expect(phrase('propose_change', { action: 'buy_machine', inputs: {} })).toBe('Suggest: buy machine')
    expect(phrase('buy_machine', { also_make: true })).toBe('Buy machine and switch to making')
    expect(phrase('buy_machine', { also_make: false })).toBe('Buy machine')
    expect(phrase('propose_change', { action: 'buy_machine', inputs: { also_make: true } })).toBe('Suggest: buy machine and switch to making')
  })

  it('says a machine came with the switch only when it did', () => {
    const row = (d: Partial<Decision>) => what({ action: 'buy_machine', proposal_id: null, inputs_json: { also_make: true }, changes_json: { labor_mode: 'machine' }, ...d } as Decision)
    expect(row({ changes_json: { labor_mode: 'machine', mode: 'make' } })).toBe('Buy machine and switch to making')
    expect(row({ proposal_id: 3 })).toBe('Buy machine (approving suggestion #3)') // the shop made its own by then
    expect(row({ action: 'propose_change', inputs_json: { action: 'buy_machine', inputs: { also_make: true } }, changes_json: {} })).toBe('Suggest: buy machine and switch to making')
  })
})
