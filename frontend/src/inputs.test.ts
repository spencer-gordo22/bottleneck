// made-up values only
import { describe, expect, it } from 'vitest'
import { build } from './inputs'
import { NO_SHOCKS } from './shocks'

const f = { to: 'buy', ingredient: 'flour', lbs: '4', response: 'absorb', menu_price: '2.5', target: 'order_supplies',
  pork_g: '3', cabbage_g: '5', wrapper_g: '', other_filling_g: '1', reason: 'r' }

describe('build', () => {
  it('sends what each action needs', () => {
    expect(build('buy_machine', f, NO_SHOCKS)).toEqual({})
    expect(build('switch_mode', f, NO_SHOCKS)).toEqual({ to: 'buy' })
    expect(build('order_supplies', f, NO_SHOCKS)).toEqual({ ingredient: 'flour', lbs: 4 })
    expect(build('change_recipe', f, NO_SHOCKS)).toEqual({ pork_g: 3, cabbage_g: 5, other_filling_g: 1 }) // blank left out
  })

  it('sends slider percents as fractions with the chosen response', () => {
    const shocks = { ...NO_SHOCKS, pork: 20 }
    expect(build('respond_to_shock', { ...f, response: 'raise_menu_price' }, shocks)).toEqual({
      shocks: { pork: 0.2, flour: 0, cabbage: 0, gas: 0 }, response: 'raise_menu_price', menu_price_per_dumpling: 2.5,
    })
    expect(build('respond_to_shock', f, shocks)).toEqual({ shocks: { pork: 0.2, flour: 0, cabbage: 0, gas: 0 }, response: 'absorb' })
  })

  it('wraps a suggestion around the suggested action', () => {
    expect(build('propose_change', f, NO_SHOCKS)).toEqual({ action: 'order_supplies', inputs: { ingredient: 'flour', lbs: 4 } })
  })
})
