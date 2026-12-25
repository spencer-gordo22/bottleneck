// made-up values only, worked out by hand
import { expect, it } from 'vitest'
import { PREP, share, stepTimes } from './steps'

const SHOP: Record<string, number | null> = {
  dough_mix_minutes: 5, filling_mix_minutes: 8, mix_batch_dumplings: 60, fold_rate_per_hr: 120, machine_rate_per_hr: 1800,
  machine_setup_clean_hours_per_day: 0.25, prep_hours_per_day: 2, steam_minutes: 10, steamer_capacity: 40,
  serve_minutes_per_order: 2, dumplings_per_order: 8, qty_per_day: 100,
}
const times = (other: typeof SHOP = {}) => {
  const steps = stepTimes((k) => ({ ...SHOP, ...other })[k] ?? null)
  const column = (way: 'hand' | 'machine') => steps.map(({ [way]: t }) => (t === 'none' ? t : t.seconds))
  const slowest = (way: 'hand' | 'machine') => steps.filter(({ [way]: t }) => t !== 'none' && t.slowest).map((s) => s.name)
  return { steps, hand: column('hand'), machine: column('machine'), slowest: [slowest('hand'), slowest('machine')] }
}

it('shares each step out over the dumplings made in it', () => {
  const { steps, hand, machine, slowest } = times()
  expect(steps.map((s) => s.name)).toEqual(['Mix dough', 'Mix filling', 'Roll wrappers', 'Fold', 'Set up and clean machine', 'Steam', 'Serve'])
  // 300 s / 60, 480 s / 60, nobody timed it, 3600 s / 120, by hand there is no machine, 600 s / 40, 120 s / 8
  expect(hand).toEqual([5, 8, null, 30, 'none', 15, 15])
  expect(machine).toEqual([5, 8, null, 2, 9, 15, 15]) // 3600 s / 1800, 900 s / 100
  expect(slowest).toEqual([['Fold'], ['Steam', 'Serve']]) // a tie marks both
  expect(share(PREP, (k) => SHOP[k])).toBe(72) // 7200 s / 100
})

it('takes the machine setup for the slowest step on a slow day', () => {
  const { machine, slowest } = times({ qty_per_day: 10 })
  expect([machine[4], slowest[1]]).toEqual([90, ['Set up and clean machine']])
})

it('has no number for a step whose setting is missing, or with nothing to divide by', () => {
  const { hand, machine } = times({ dough_mix_minutes: null, mix_batch_dumplings: 0, fold_rate_per_hr: 0, qty_per_day: null })
  expect(hand).toEqual([null, null, null, null, 'none', 15, 15])
  expect(machine).toEqual([null, null, null, 2, null, 15, 15])
  expect(stepTimes(() => null).flatMap(({ hand, machine }) => [hand, machine]).filter((t) => t !== 'none' && (t.slowest || t.seconds !== null))).toEqual([])
})
