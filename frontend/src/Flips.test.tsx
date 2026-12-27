// @vitest-environment jsdom
// made-up values only
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { Flips } from './Flips'
import type { OptimizeResult } from './types'

afterEach(cleanup)
const flips = { operator_hours: 2.41, machine_rate_per_hr: 1104.9, under_qty: { qty: 40.6, to: 'buy' as const } }
const best = { best: 'machine', runner_up: 'buy', flips } as OptimizeResult
const onTry = vi.fn()
const line = (p: Partial<OptimizeResult> = {}) => {
  cleanup()
  return render(<Flips p={{ ...best, ...p }} shift={3} onTry={onTry} />).container.textContent.replace(/\u00a0/g, ' ').replace(' ?', '')
}

it('says what would make another plan win, and nothing when nothing would', () => {
  expect(line()).toBe('Frozen wins if: speed under 1,105/hr · operator on 3-hr minimum · under 41/day.')
  expect(line({ flips: { operator_hours: null, machine_rate_per_hr: null, under_qty: null } })).toBe('')
})

it('names another plan that wins at the lower volume', () => {
  expect(line({ runner_up: 'hand' })).toBe('Hand wins if: speed under 1,105/hr · operator on 3-hr minimum. Frozen wins if: under 41/day.')
})

it('shows only the parts there are', () => {
  const none = { operator_hours: null, machine_rate_per_hr: null }
  expect(line({ best: 'hand', runner_up: 'machine', flips: { ...flips, ...none } })).toBe('Frozen wins if: under 41/day.')
  expect(line({ best: 'buy', flips: { ...none, under_qty: { qty: 9, to: 'machine' } } })).toBe('Machine wins if: under 9/day.')
  expect(line({ best: 'buy', flips: { ...none, under_qty: { qty: 9.3, to: 'machine' } } })).toBe('Machine wins if: under 9/day.') // rounded, as a break-even is shown
  expect(line({ flips: { ...flips, under_qty: null } })).toBe('Frozen wins if: speed under 1,105/hr · operator on 3-hr minimum.')
  expect(line({ flips: { ...flips, machine_rate_per_hr: 0.5, under_qty: null } })).toBe('Frozen wins if: operator on 3-hr minimum.') // not "under 0/hr"
  for (const operator_hours of [3, 3.1]) expect(line({ flips: { ...flips, operator_hours } })).not.toContain('operator') // 3 paid hours don't change the plan
})

it('tries a number the other plan really wins at', () => {
  const tried = (qty: number) => {
    line({ flips: { ...flips, under_qty: { qty, to: 'buy' } } })
    onTry.mockClear()
    for (const b of screen.getAllByRole('button').slice(0, 3)) fireEvent.click(b)
    return onTry.mock.calls
  }
  // under 40.6 a day it's 40. at 41 or right at 40 the plan would stay
  expect(tried(40.6)).toEqual([['machine_rate_per_hr', '1104'], ['operator_min_shift_hours', '3'], ['qty_per_day', '40']])
  expect([tried(40.2)[2], tried(40)[2]]).toEqual([['qty_per_day', '40'], ['qty_per_day', '39']])
})

it('explains each number', () => {
  line()
  const { title } = screen.getByRole('button', { name: 'Why these numbers' })
  expect(title).toMatch(/vendor's claim, not tested\.\nPaid at least 3 hours a day, .*\nWith fewer dumplings .*$/)
})
