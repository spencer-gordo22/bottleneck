// made-up values only
import { expect, it } from 'vitest'
import { about, cash, change, commas, decimals, dollars, money, months, pct, plainNumber, thousands, whole } from './format'

it('writes money to the cent, rounded normally', () => {
  expect([1.234, 1.236, 1234.5, 0, -12.4, -0.001].map(money)).toEqual(['$1.23', '$1.24', '$1,234.50', '$0.00', '−$12.40', '$0.00'])
})

it('writes money in whole dollars once cents say nothing', () => {
  expect([1.234, 99.99, 99.996, 1234.5, -136.4].map(cash)).toEqual(['$1.23', '$99.99', '$100', '$1,235', '−$136'])
})

it('takes more decimals only where a rounded number would be untrue', () => {
  expect([0.286, 0.004, 0, 1.1].map((n) => decimals(n, 2))).toEqual([2, 3, 2, 2])
  expect([12, 12.4, 1.5, 0.04].map((n) => decimals(n, 0))).toEqual([0, 0, 1, 2])
  expect([NaN, Infinity, 1e-300].map((n) => decimals(n, 0))).toEqual([0, 0, 9])
})

it('writes a profit in whole dollars', () => {
  expect([153.36, 1234.5, -12.4, -0.4].map(dollars)).toEqual(['$153', '$1,235', '−$12', '$0'])
})

it('writes a big amount in thousands, and one under $10,000 in full', () => {
  expect([230348, 10000, 9999, 1234567, 0, -12400].map(thousands)).toEqual(['$230k', '$10k', '$9,999', '$1,235k', '$0', '−$12k'])
})

it('writes shares in whole percents', () => {
  expect([0.697, 0.694, 1, -0.052, -0.001].map(pct)).toEqual(['70%', '69%', '100%', '−5%', '0%'])
})

it('writes volumes in whole dumplings', () => {
  expect([93.4, 93.6, 1234.2, -0.4].map(whole)).toEqual(['93', '94', '1,234', '0'])
})

it('writes a wait in whole months, and says when it never ends', () => {
  expect([0.4, 0.6, 1.4, 1.6, 37.4, 1234, null].map(months)).toEqual(['under a month', '1 month', '1 month', '2 months', '37 months', '1,234 months', 'never'])
})

it('writes a wait roughly: in months under 2 years, then in whole years', () => {
  expect([0.4, 0.6, 14.2, 23.4, 23.6, 29, 55, null].map(about)).toEqual(['under a month', 'about 1 month', 'about 14 months', 'about 23 months', 'about 2 years', 'about 2 years', 'about 5 years', 'never'])
})

it('says n/a for a missing or broken number', () => {
  expect([money, cash, dollars, thousands, pct, whole].flatMap((f) => [f(NaN), f(Infinity)])).toEqual(Array(12).fill('n/a'))
  expect([change(NaN, 1), change(1, Infinity)]).toEqual(['n/a', 'n/a'])
})

it('puts commas in a number that is text, and leaves its decimals', () => {
  expect(['', '7', '999', '1234', '1234567', '-1234', '1234.50', '0.12345', '.12345', '1.10'].map(commas))
    .toEqual(['', '7', '999', '1,234', '1,234,567', '-1,234', '1,234.50', '0.12345', '.12345', '1.10'])
})

it('reads a number from what is typed or pasted', () => {
  expect(['1,234', '$1,234.50', ' 12 ', '-5', '-$5', '.5', '2e3'].map(plainNumber)).toEqual(['1234', '1234.50', '12', '-5', '-5', '.5', '2e3'])
  expect(['4.', '01500', '-007', '0', '00', '0.5'].map(plainNumber)).toEqual(['4', '1500', '-7', '0', '0', '0.5'])
})

it('counts anything else as empty', () => {
  for (const text of ['', ' ', '-', '$', ',', '.', 'abc', '1e', '+5', '1 2', '1.2.3', '5%', 'NaN', 'Infinity', '0x10', '1e999', '9'.repeat(400)]) expect([text, plainNumber(text)]).toEqual([text, ''])
})

it('takes a difference from the two prices as shown', () => {
  expect(change(1.203, 1.1)).toBe('−$0.10')
  expect(change(1.204, 1.206)).toBe('+$0.01') // $1.20 and $1.21 on the page
  expect(change(1.2, 1.2004)).toBe('$0.00')
})
