// made-up values only
import { expect, it } from 'vitest'
import { planRequest, stepTo, usable } from './plan'

it('asks for what you typed, and leaves the rest to the shop', () => {
  const shocks = { pork: 0, flour: 0, cabbage: 0, seasoning: 0, fuel: 0, rent_energy: 0 }
  expect(planRequest({})).toEqual({ shocks, config: {} })
  expect(planRequest({ qty_per_day: '50', menu_price_per_dumpling: '1.5' })).toEqual({ qty_per_day: 50, menu_price: 1.5, shocks, config: {} })
  expect(planRequest({ folders: '2.4', open_days_per_year: '300' }).config).toEqual({ folders: 2, open_days_per_year: 300 }) // the shop's settings go under their own names
  expect(planRequest({ machine_price: '900', machine_rate_per_hr: '70', operator_min_shift_hours: '3' }).config).toEqual({ machine_price: 900, machine_rate_per_hr: 70, operator_min_shift_hours: 3 })
  expect(['0.4', '50.6'].map((qty_per_day) => planRequest({ qty_per_day }).qty_per_day)).toEqual([1, 51]) // whole dumplings
  expect(planRequest({ qty_per_day: '', menu_price_per_dumpling: ' ' })).toEqual({ shocks, config: {} }) // cleared, on the way to typing something else
  expect(planRequest({ qty_per_day: '0', menu_price_per_dumpling: '-5' })).toEqual({ qty_per_day: 0, menu_price: -5, shocks, config: {} }) // the server says what is wrong
})

it('sends the sliders along, in whole percents', () => {
  expect(planRequest({}, { pork: 20, flour: 0, cabbage: -5, seasoning: 10, gas: 50, rent_energy: 15 })).toEqual({ shocks: { pork: 20, flour: 0, cabbage: -5, seasoning: 10, fuel: 50, rent_energy: 15 }, config: {} })
})

it('reads each box on its own, so a bad one doesn’t undo the others', () => {
  for (const bad of ['', undefined, '0', '-3', 'x']) expect(usable({ qty_per_day: bad, menu_price_per_dumpling: '0.4' })).toEqual({ menu_price_per_dumpling: 0.4 })
  expect(usable({ hand_share: '0', hand_scrap_pct: '0', machine_scrap_pct: '0', operator_min_shift_hours: '0', machine_price: '0', folders: '0', machine_rate_per_hr: '0' }))
    .toEqual({ hand_share: 0, hand_scrap_pct: 0, machine_scrap_pct: 0, operator_min_shift_hours: 0, machine_price: 0 }) // none by hand is a choice, no staff isn't
  expect(usable({ open_days_per_year: '400', folders: '10001', steamers: '4' })).toEqual({})
  expect(usable({ open_days_per_year: '366', folders: '10000', steamers: '3' })).toEqual({ open_days_per_year: 366, folders: 10000, steamers: 3 })
  expect(['50', '50.4', '0.4'].map((qty_per_day) => usable({ qty_per_day }).qty_per_day)).toEqual([50, 50, 1])
})

it('takes one action to get the shop to a plan', () => {
  const [both, buy_machine, make, buy] = [{ action: 'buy_machine', inputs: { also_make: true } }, { action: 'buy_machine', inputs: {} }, { action: 'switch_mode', inputs: { to: 'make' } }, { action: 'switch_mode', inputs: { to: 'buy' } }]
  const [frozen, hand, machine] = [{ mode: 'buy', labor_mode: 'hand' }, { mode: 'make', labor_mode: 'hand' }, { mode: 'make', labor_mode: 'machine' }] as const
  expect([frozen, hand, machine].map((shop) => stepTo('machine', shop))).toEqual([both, buy_machine, 'there'])
  expect([frozen, hand, machine].map((shop) => stepTo('buy', shop))).toEqual(['there', buy, buy])
  expect([frozen, hand, machine].map((shop) => stepTo('hand', shop))).toEqual([make, 'there', null]) // a machine can't be sold
  expect([frozen, hand, machine].map((shop) => stepTo('mixed', shop))).toEqual([null, null, null]) // nor the folding split
  expect(stepTo('machine', { mode: 'buy', labor_mode: 'machine' })).toEqual(make) // it has one, unused
})
