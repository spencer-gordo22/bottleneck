// made-up values only
import { expect, it } from 'vitest'
import { planRequest, typedNumber, typedVolume } from './plan'

it('asks for what you typed, and leaves the rest to the shop', () => {
  const shocks = { pork: 0, flour: 0, cabbage: 0, fuel: 0 }
  expect(planRequest({})).toEqual({ shocks })
  expect(planRequest({ qty: '50', price: '1.5', margin: '40' })).toEqual({ qty_per_day: 50, menu_price: 1.5, target_margin: 0.4, shocks })
  expect(['0.4', '50.6'].map((qty) => planRequest({ qty }).qty_per_day)).toEqual([1, 51]) // whole dumplings
  expect(planRequest({ qty: '', price: ' ' })).toEqual({ shocks }) // cleared, on the way to typing something else
  expect(planRequest({ qty: '0', margin: '-5' })).toEqual({ qty_per_day: 0, target_margin: -0.05, shocks }) // the server says what is wrong
})

it('sends the sliders along, in whole percents', () => {
  expect(planRequest({}, { pork: 20, flour: 0, cabbage: -5, gas: 50 })).toEqual({ shocks: { pork: 20, flour: 0, cabbage: -5, fuel: 50 } })
})

it('reads each box on its own, so a bad one doesn’t undo the others', () => {
  expect(['2', '0.4', '', undefined, '0', '-3', 'x'].map(typedNumber)).toEqual([2, 0.4, null, null, null, null, null])
  expect(['50', '50.4', '0.4', '', '0'].map(typedVolume)).toEqual([50, 50, 1, null, null])
})
