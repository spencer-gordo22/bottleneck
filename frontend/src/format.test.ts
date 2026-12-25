// made-up values only
import { expect, it } from 'vitest'
import { change, dollars, money, money3, moneyUp, pct, pct1, pctShort, whole } from './format'

it('writes money to the cent, rounded normally', () => {
  expect([1.234, 1.236, 1234.5, 0, -12.4, -0.001].map(money)).toEqual(['$1.23', '$1.24', '$1,234.50', '$0.00', '−$12.40', '$0.00'])
})

it('rounds a price up to the next cent where ordinary rounding falls short', () => {
  expect([1.234, 0.6012, 1234.561].map(moneyUp)).toEqual(['$1.24', '$0.61', '$1,234.57'])
})

it('leaves a price that is already a whole cent alone', () => {
  expect([0.4, 0.4000000000000001, 1.15, 0].map(moneyUp)).toEqual(['$0.40', '$0.40', '$1.15', '$0.00'])
})

it('shows the lowest price in cents that reaches the target margin', () => {
  for (let cost = 0.05; cost < 2; cost += 0.0137) {
    for (let target = 0; target < 0.95; target += 0.05) {
      const margin = (price: number) => (price - cost) / price
      const shown = Number(moneyUp(cost / (1 - target)).slice(1))
      expect(margin(shown)).toBeGreaterThanOrEqual(target - 1e-6)
      expect(margin(shown - 0.01)).toBeLessThan(target)
    }
  }
})

it('writes a profit in whole dollars', () => {
  expect([153.36, 1234.5, -12.4, -0.4].map(dollars)).toEqual(['$153', '$1,235', '−$12', '$0'])
})

it('writes shares in whole percents', () => {
  expect([0.697, 0.694, 1, -0.052, -0.001].map(pct)).toEqual(['70%', '69%', '100%', '−5%', '0%'])
})

it('writes shares to one decimal when asked', () => {
  expect([0.697, 0.6996, -0.052, -0.0001].map(pct1)).toEqual(['69.7%', '70.0%', '−5.2%', '0.0%'])
})

it('leaves off a decimal that says nothing', () => {
  expect([0.695, 0.7, 0.0004, -0.152, -0.3].map(pctShort)).toEqual(['69.5%', '70%', '0%', '−15.2%', '−30%'])
})

it('writes a part of a cost to a tenth of a cent', () => {
  expect([0.0045, 0.1, 1.23456, -0.02].map(money3)).toEqual(['$0.005', '$0.100', '$1.235', '−$0.020'])
})

it('writes volumes in whole dumplings', () => {
  expect([93.4, 93.6, 1234.2, -0.4].map(whole)).toEqual(['93', '94', '1,234', '0'])
})

it('says n/a for a missing or broken number', () => {
  expect([money, money3, moneyUp, dollars, pct, whole].flatMap((f) => [f(NaN), f(Infinity)])).toEqual(Array(12).fill('n/a'))
  expect([change(NaN, 1), change(1, Infinity)]).toEqual(['n/a', 'n/a'])
})

it('takes a difference from the two prices as shown', () => {
  expect(change(1.203, 1.1)).toBe('−$0.10')
  expect(change(1.204, 1.206)).toBe('+$0.01') // $1.20 and $1.21 on the page
  expect(change(1.2, 1.2004)).toBe('$0.00')
})
