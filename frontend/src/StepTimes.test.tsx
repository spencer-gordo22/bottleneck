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
/** a step's cells: by hand, by machine */
const row = (name: string) => [...screen.getByRole('cell', { name }).closest('tr')!.cells].slice(1).map((c) => c.textContent)

it('says the seconds of every step by hand and by machine, and which timed one is slowest', () => {
  show()
  expect(['Mix dough', 'Mix filling', 'Roll wrappers', 'Fold', 'Set up and clean machine', 'Steam', 'Serve'].map(row)).toEqual([
    ['5 s', '5 s'], ['8 s', '8 s'], ['not modeled', 'not modeled'], ['27.7 sslowest timed', '2 s'], ['none', '9 s'], ['15 s', '15 sslowest timed'], ['7.5 s', '7.5 s']])
  expect([...document.querySelectorAll<HTMLElement>('.slowest .bar > div')].map((d) => d.style.width)).toEqual(['100%', expect.stringMatching(/^54\.1/)]) // both columns on one scale
  screen.getByText((_, el) => el?.textContent === "Prep time in the cost: 72 s a dumpling, for dough, filling and cleanup. Rolling wrappers isn't in it.")
})

it('tells on a tap what a time is made of and where it comes from', () => {
  show()
  fireEvent.click(screen.getAllByRole('button', { name: '15 s' })[0])
  expect(screen.getByRole('note').textContent).toBe(
    '15 s a dumpling. A full steamer, shared by the dumplings in it. A part-full one takes as long, so then it is more for each.\n[steam_minutes]\n[steamer_capacity]')
})

it('follows a decision and the dumplings a day, and never divides by nothing', () => {
  show({ fold_rate_per_hr: 60, mix_batch_dumplings: 0 }, null)
  expect(['Mix dough', 'Fold', 'Set up and clean machine'].map(row)).toEqual([['not modeled', 'not modeled'], ['60 sslowest timed', '2 s'], ['none', 'not modeled']])
  expect(screen.queryByText(/Prep time/)).toBeNull()
  expect(document.body.textContent).not.toMatch(/Infinity|NaN/)
})
