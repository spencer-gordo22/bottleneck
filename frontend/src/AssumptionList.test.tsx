// @vitest-environment jsdom
// made-up values only
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { AssumptionList } from './AssumptionList'
import { fakeShop } from './fakeShop'
import type { Assumptions } from './types'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
const a = (value: number, unit: string, kind: Assumptions[string]['kind']) => ({ value, unit, kind, source: 'made up', note: '' })
const assumptions: Assumptions = {
  pork_g: a(4, 'g/dumpling', 'sourced'), wage_hr: a(10, 'USD/hr', 'sourced'), waste_pct: a(0.1, 'fraction', 'assumed'),
  folders: a(1, 'count', 'my choice'), steam_minutes: a(9, 'min/batch', 'observed'),
}

it('lists every number the server sent once opened, as the page uses it now, each sourced or my choice', async () => {
  const series = (id: string, unit: string, last: number) => ({ [`/api/prices/${id}`]: () => ({ series: id, unit, points: [{ date: '2030-01-01', value: 9 }, { date: '2030-02-01', value: last }] }) })
  const sent = fakeShop({ ...series('APU0000FD4101', 'USD/lb', 2), ...series('APU0000701111', 'USD/lb', 0.5), ...series('APUS49A74714', 'USD/gal', 3) })
  render(<AssumptionList assumptions={assumptions} now={{ pork_g: 5, folders: 2 }} from={(k) => (k === 'wage_hr' ? 'Hourly pay: where it is from' : k)} />)
  const rows = () => screen.queryAllByRole('listitem').map((li) => [...li.children].map((c) => c.textContent))
  expect([rows(), sent]).toEqual([[], []]) // the store prices aren't asked for until it's opened
  fireEvent.click(screen.getByRole('button', { name: 'Assumptions' }))
  await screen.findByText(/^Pork price/)
  expect(screen.getByText(/^Where the numbers come from:/).textContent).toBe('Where the numbers come from: Los Angeles for pay, rent, permits, gas, the menu price and the other shops. ' +
    "Ingredient prices and the frozen supplier are national. The survey behind building work and equipment doesn't say where its shops are. Each is the best source I found.")
  expect(rows()).toEqual([
    ['Pork each: 5 g', 'my choice'], // changed, so no longer the sourced one
    ['Hourly pay: $10.00 per hour', 'sourced'],
    ['Food wasted: 10%', 'my choice'],
    ['People folding: 2', 'my choice'],
    ['Steaming time: 9 minutes a batch', 'my choice'],
    ['Pork price, February 2030: $2.00 a lb', 'sourced'], ['Flour price, February 2030: $0.50 a lb', 'sourced'], ['Fuel price, February 2030: $3.00 a gallon', 'sourced'],
  ])
  fireEvent.click(screen.getByRole('button', { name: '$10.00 per hour' }))
  expect(screen.getByRole('note').textContent).toBe("Hourly pay for a folder or the machine's operator: where it is from")
  fireEvent.click(screen.getByRole('button', { name: '$3.00 a gallon' }))
  expect(screen.getByRole('link').getAttribute('href')).toBe('https://fred.stlouisfed.org/series/APUS49A74714')
})
