// @vitest-environment jsdom
// made-up values only
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it } from 'vitest'
import { StepTimes } from './StepTimes'
import type { Assumptions, Config } from './types'

afterEach(cleanup)

const SHOP = { dough_mix_minutes: 5, filling_mix_minutes: 8, mix_batch_dumplings: 60, fold_rate_per_hr: 130, machine_rate_per_hr: 1800,
  machine_setup_clean_hours_per_day: 0.25, prep_hours_per_day: 2, steam_minutes: 10, steamer_capacity: 40, serve_minutes_per_order: 1, dumplings_per_order: 8 }
const ASSUMPTIONS = Object.fromEntries(Object.entries(SHOP).map(([k, value]) => [k, { value, unit: '', kind: 'assumed', source: '', note: '' }])) as unknown as Assumptions
const show = (config: Config = {}, qty: number | null = 100) => render(<StepTimes config={config} assumptions={ASSUMPTIONS} qty={qty} source={(k) => `[${k}]`} />)
/** a step's cells: by hand, by machine, or one for both */
const row = (name: string) => [...screen.getByRole('cell', { name }).closest('tr')!.cells].slice(1).map((c) => c.textContent)

it('says how long each step takes, once where hand and machine are the same', () => {
  show()
  expect(['Mix dough', 'Mix filling', 'Roll wrappers', 'Fold', 'Machine setup, cleaning', 'Steam', 'Serve'].map(row)).toEqual([
    ['5 min per batch of 60'], ['8 min per batch of 60'], ['not measured'], ['28 seconds each', '2 seconds each'], ['none', '15 min a day'], ['10 min per batch of 40'], ['8 seconds each']])
  expect([...document.querySelectorAll('tr')].map((r) => [...r.cells].reduce((n, c) => n + c.colSpan, 0))).toEqual(Array(8).fill(3)) // every row fills the table
  expect(document.querySelector('p.muted')!.textContent).toBe('The cost pays 120 min a day for dough, filling and cleanup, not rolling wrappers.')
  // 5 + 8 + 27.7 + 15 + 7.5, and 5 + 8 + 2 + 9 + 15 + 7.5: rounded once, at the end
  expect(document.querySelector('small')!.textContent).toBe('Per dumpling: 63 seconds by hand, 47 seconds by machine, without rolling wrappers.')
})

it('tells on a tap what a time is made of and where it comes from', () => {
  show()
  const tap = (name: string) => (fireEvent.click(screen.getByRole('button', { name })), screen.getByRole('note').textContent)
  expect(tap('10 min per batch of 40')).toBe('A full steamer. A part-full one takes as long.\n[steam_minutes]\n[steamer_capacity]')
  fireEvent.click(screen.getByRole('button', { name: '10 min per batch of 40' }))
  expect(tap('15 min a day')).toBe('Once a day, however many you make.\n[machine_setup_clean_hours_per_day]')
})

it('follows a decision, and never divides by nothing', () => {
  show({ fold_rate_per_hr: 60, mix_batch_dumplings: 0 })
  expect(['Mix dough', 'Fold'].map(row)).toEqual([['not measured'], ['60 seconds each', '2 seconds each']])
  expect(document.querySelector('small')!.textContent).toBe('Per dumpling: not measured by hand, not measured by machine, without rolling wrappers.')
  expect(document.body.textContent).not.toMatch(/Infinity|NaN/)
})
