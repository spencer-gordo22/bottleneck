// @vitest-environment jsdom
// made-up values only
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { StepTimes } from './StepTimes'
import type { Assumptions, Config } from './types'

afterEach(cleanup)

const SHOP = { dough_mix_minutes: 5, filling_mix_minutes: 8, mix_batch_dumplings: 60, fold_rate_per_hr: 130, machine_rate_per_hr: 1800,
  machine_setup_clean_hours_per_day: 0.25, prep_cleanup_minutes_per_day: 15, steam_minutes: 10, steamer_capacity: 40, serve_minutes_per_order: 1, dumplings_per_order: 8 }
const ASSUMPTIONS = Object.fromEntries(Object.entries(SHOP).map(([k, value]) => [k, { value, unit: '', kind: 'assumed', source: '', note: '' }])) as unknown as Assumptions
const show = (config: Config = {}, qty: number | null = 300) => render(<StepTimes config={config} assumptions={ASSUMPTIONS} qty={qty} source={(k) => `[${k}]`} />)
/** a step's cells: by hand, by machine, or one for both */
const row = (name: string) => [...screen.getByRole('cell', { name }).closest('tr')!.cells].slice(1).map((c) => c.textContent)

it('says how long each step takes, once where hand and machine are the same', () => {
  show()
  expect(['Mix dough', 'Mix filling', 'Roll wrappers', 'Fold', 'Machine setup, cleaning', 'Steam', 'Serve'].map(row)).toEqual([
    ['5 min per batch of 60'], ['8 min per batch of 60'], ['not measured'], ['28 seconds each', '2 seconds each'], ['none', '15 min a day'], ['10 min per batch of 40'], ['8 seconds each']])
  expect([...document.querySelectorAll('tr')].map((r) => [...r.cells].reduce((n, c) => n + c.colSpan, 0))).toEqual(Array(8).fill(3)) // every row fills the table
  expect(document.querySelector('p.muted')!.textContent).toBe('Paid prep at 300 a day: 80 min. Each batch of 60 takes 5 min for dough and 8 min for filling. Cleanup adds 15 min a day.')
  expect(document.querySelector('small')!.textContent).toBe('Folding one dumpling: 28 s by hand, 2 s by machine.')
})

it('says that rolling wrappers by hand has no time, and which way that tilts the costs', () => {
  show()
  expect(row('Roll wrappers')).toEqual(['not measured'])
  screen.getByText("Rolling wrappers by hand isn't timed, so hand folding looks a bit cheaper than it is.")
})

it('tells on a tap what a time is made of and where it comes from', () => {
  show()
  const tap = (name: string) => (fireEvent.click(screen.getByRole('button', { name })), screen.getByRole('note').textContent)
  expect(tap('10 min per batch of 40')).toBe('A full steamer. A part-full one takes as long.\n[steam_minutes]\n[steamer_capacity]')
  fireEvent.click(screen.getByRole('button', { name: '10 min per batch of 40' }))
  expect(tap('15 min a day')).toBe('Once a day, however many you make.\n[machine_setup_clean_hours_per_day]')
  fireEvent.click(screen.getByRole('button', { name: '15 min a day' }))
  expect(tap('28 s')).toBe('[fold_rate_per_hr]')
})

it('works the prep out at any number of dumplings, a part batch by its share', () => {
  const prep = (qty: number | null, config?: Config) => (cleanup(), show(config, qty), document.querySelector('p.muted')?.textContent!.match(/^Paid prep at (.*? min)\./)?.[1])
  expect([1, 90, 1500].map((qty) => prep(qty))).toEqual(['1 a day: 15 min', '90 a day: 35 min', '1,500 a day: 340 min']) // 1.5 batches of 13 minutes and the 15
  expect(prep(90, { dough_mix_minutes: 9 })).toBe('90 a day: 41 min')
  expect(prep(null)).toBeUndefined()
  fireEvent.click((show(), screen.getByRole('button', { name: '80 min' })))
  expect(screen.getByRole('note').textContent).toBe('The mixing and the cleanup together. A part batch counts for its share.\n[qty_per_day]')
})

it('follows a decision, and never divides by nothing', () => {
  show({ fold_rate_per_hr: 0, machine_rate_per_hr: 4000, mix_batch_dumplings: 0 })
  expect(['Mix dough', 'Fold'].map(row)).toEqual([['not measured'], ['not measured', 'under 1 second each']])
  expect(document.querySelector('small')!.textContent).toBe('Folding one dumpling: not measured by hand, under 1 s by machine.')
  expect(document.body.textContent).not.toMatch(/Infinity|NaN/)
})
