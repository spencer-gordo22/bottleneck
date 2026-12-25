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
  const sent = fakeShop({ ...series('APU0000FD4101', 'USD/lb', 2), ...series('APU0000701111', 'USD/lb', 0.5), ...series('GASREGW', 'USD/gal', 3) })
  render(<AssumptionList assumptions={assumptions} now={{ pork_g: 5, folders: 2 }} from={(k) => `where ${k} is from`} />)
  const rows = () => screen.queryAllByRole('listitem').map((li) => [...li.children].map((c) => c.textContent))
  expect([rows(), sent]).toEqual([[], []]) // the store prices aren't asked for until it's opened
  fireEvent.click(screen.getByRole('button', { name: 'Assumptions' }))
  await screen.findByText(/^pork price/)
  expect(rows()).toEqual([
    ['pork in each dumpling: 5 g per dumpling', 'my choice'], // changed, so no longer the sourced one
    ["hourly pay for a folder or the machine's operator: $10.00 an hour", 'sourced'],
    ['share of ingredients thrown out: 10%', 'my choice'],
    ['fewest people folding by hand at once: 2', 'my choice'],
    ['minutes to steam a batch: 9 minutes a batch', 'my choice'],
    ['pork price, February 2030: $2.00 a lb', 'sourced'], ['flour price, February 2030: $0.50 a lb', 'sourced'], ['gas price, February 2030: $3.00 a gallon', 'sourced'],
  ])
  fireEvent.click(screen.getByRole('button', { name: '$10.00 an hour' }))
  expect(screen.getByRole('note').textContent).toBe('where wage_hr is from')
  fireEvent.click(screen.getByRole('button', { name: '$3.00 a gallon' }))
  expect(screen.getByRole('link').getAttribute('href')).toBe('https://fred.stlouisfed.org/series/GASREGW')
})
