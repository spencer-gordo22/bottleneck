// made-up values only
import { expect, it } from 'vitest'
import { planRequest, stepsTo, typedNumber, typedVolume } from './plan'

it('asks for what you typed, and leaves the rest to the shop', () => {
  const shocks = { pork: 0, flour: 0, cabbage: 0, seasoning: 0, fuel: 0, rent_energy: 0 }
  expect(planRequest({})).toEqual({ shocks })
  expect(planRequest({ qty: '50', price: '1.5', margin: '40' })).toEqual({ qty_per_day: 50, menu_price: 1.5, target_margin: 0.4, shocks })
  expect(['0.4', '50.6'].map((qty) => planRequest({ qty }).qty_per_day)).toEqual([1, 51]) // whole dumplings
  expect(planRequest({ qty: '', price: ' ' })).toEqual({ shocks }) // cleared, on the way to typing something else
  expect(planRequest({ qty: '0', margin: '-5' })).toEqual({ qty_per_day: 0, target_margin: -0.05, shocks }) // the server says what is wrong
})

it('sends the sliders along, in whole percents', () => {
  expect(planRequest({}, { pork: 20, flour: 0, cabbage: -5, seasoning: 10, gas: 50, rent_energy: 15 })).toEqual({ shocks: { pork: 20, flour: 0, cabbage: -5, seasoning: 10, fuel: 50, rent_energy: 15 } })
})

it('reads each box on its own, so a bad one doesn’t undo the others', () => {
  expect(['2', '0.4', '', undefined, '0', '-3', 'x'].map(typedNumber)).toEqual([2, 0.4, null, null, null, null, null])
  expect(['50', '50.4', '0.4', '', '0'].map(typedVolume)).toEqual([50, 50, 1, null, null])
})

it('takes only the actions the shop still needs to get to a plan', () => {
  const [buy_machine, make, buy] = [{ action: 'buy_machine', inputs: {} }, { action: 'switch_mode', inputs: { to: 'make' } }, { action: 'switch_mode', inputs: { to: 'buy' } }]
  const [frozen, hand, machine] = [{ mode: 'buy', labor_mode: 'hand' }, { mode: 'make', labor_mode: 'hand' }, { mode: 'make', labor_mode: 'machine' }] as const
  expect([frozen, hand, machine].map((shop) => stepsTo('machine', shop))).toEqual([[buy_machine, make], [buy_machine], []])
  expect([frozen, hand, machine].map((shop) => stepsTo('buy', shop))).toEqual([[], [buy], [buy]])
  expect([frozen, hand, machine].map((shop) => stepsTo('hand', shop))).toEqual([[make], [], null]) // a machine can't be sold
  expect([frozen, hand, machine].map((shop) => stepsTo('mixed', shop))).toEqual([null, null, null]) // nor the folding split
  expect(stepsTo('machine', { mode: 'buy', labor_mode: 'machine' })).toEqual([make]) // it has one, unused
})
