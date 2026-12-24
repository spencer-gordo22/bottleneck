// made-up values only
import { expect, it } from 'vitest'
import { planRequest, volume } from './plan'

it('asks for what you typed, and leaves the rest to the shop', () => {
  expect(planRequest({})).toEqual({})
  expect(planRequest({ qty: '50', price: '1.5', margin: '40' })).toEqual({ qty_per_day: 50, menu_price: 1.5, target_margin: 0.4 })
  expect(planRequest({ qty: '', price: ' ' })).toEqual({}) // cleared, on the way to typing something else
  expect(planRequest({ qty: '0', margin: '-5' })).toEqual({ qty_per_day: 0, target_margin: -0.05 }) // the server says what is wrong
})

it('draws the charts at the volume you typed, else at the shop’s', () => {
  expect([volume('50', 90), volume('50.4', 90), volume('', 90), volume(undefined, 90), volume('0', 90), volume('-3', null)]).toEqual([50, 50, 90, 90, 90, null])
})
