// made-up values only
import { expect, it } from 'vitest'
import { planRequest, volume } from './plan'

it('asks for what you typed, and leaves the rest to the shop', () => {
  const shocks = { pork: 0, flour: 0, cabbage: 0, fuel: 0 }
  expect(planRequest({})).toEqual({ shocks })
  expect(planRequest({ qty: '50', price: '1.5', margin: '40' })).toEqual({ qty_per_day: 50, menu_price: 1.5, target_margin: 0.4, shocks })
  expect(planRequest({ qty: '', price: ' ' })).toEqual({ shocks }) // cleared, on the way to typing something else
  expect(planRequest({ qty: '0', margin: '-5' })).toEqual({ qty_per_day: 0, target_margin: -0.05, shocks }) // the server says what is wrong
})

it('sends the sliders along, in whole percents', () => {
  expect(planRequest({}, { pork: 20, flour: 0, cabbage: -5, gas: 50 })).toEqual({ shocks: { pork: 20, flour: 0, cabbage: -5, fuel: 50 } })
})

it('draws the charts at the volume you typed, else at the shop’s', () => {
  expect([volume('50', 90), volume('50.4', 90), volume('', 90), volume(undefined, 90), volume('0', 90), volume('-3', null)]).toEqual([50, 50, 90, 90, 90, null])
})
