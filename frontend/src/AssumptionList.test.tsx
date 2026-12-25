// @vitest-environment jsdom
// made-up values only
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { AssumptionList } from './AssumptionList'
import type { Assumptions } from './types'

afterEach(cleanup)
const a = (value: number, unit: string, kind: Assumptions[string]['kind']) => ({ value, unit, kind, source: 'made up', note: '' })
const assumptions: Assumptions = {
  pork_g: a(4, 'g/dumpling', 'sourced'), wage_hr: a(10, 'USD/hr', 'sourced'), waste_pct: a(0.1, 'fraction', 'assumed'),
  folders: a(1, 'count', 'my choice'), steam_minutes: a(9, 'min/batch', 'observed'),
}

it('lists every number the server sent once opened, as the page uses it now, each sourced or my choice', () => {
  render(<AssumptionList assumptions={assumptions} now={{ pork_g: 5, folders: 2 }} from={(k) => `where ${k} is from`} />)
  const rows = () => screen.queryAllByRole('listitem').map((li) => [...li.children].map((c) => c.textContent))
  expect(rows()).toEqual([])
  fireEvent.click(screen.getByRole('button', { name: 'Assumptions' }))
  expect(rows()).toEqual([
    ['pork in each dumpling: 5 g per dumpling', 'my choice'], // changed, so no longer the sourced one
    ["hourly pay for a folder or the machine's operator: $10.00 an hour", 'sourced'],
    ['share of ingredients thrown out: 10%', 'my choice'],
    ['fewest people folding by hand at once: 2', 'my choice'],
    ['minutes to steam a batch: 9 minutes a batch', 'my choice'],
  ])
  fireEvent.click(screen.getByRole('button', { name: '$10.00 an hour' }))
  expect(screen.getByRole('note').textContent).toBe('where wage_hr is from')
})
