// made-up values only, worked out by hand
import { expect, it } from 'vitest'
import { count, said, share, STEPS, total } from './steps'

const SHOP: Record<string, number | null> = {
  dough_mix_minutes: 5, filling_mix_minutes: 8, mix_batch_dumplings: 60, fold_rate_per_hr: 120, machine_rate_per_hr: 1800,
  machine_setup_clean_hours_per_day: 0.25, steam_minutes: 10, steamer_capacity: 40,
  serve_minutes_per_order: 2, dumplings_per_order: 8, qty_per_day: 100,
}
const shop = (other: typeof SHOP = {}) => (k: string) => ({ ...SHOP, ...other })[k] ?? null
const column = (way: 'hand' | 'machine', other?: typeof SHOP) => STEPS.map(({ per, [way]: t }) => (t === 'none' ? t : said(per, t, shop(other))))

it('says a batch and a day in minutes, the rest in seconds each', () => {
  const [dough, filling, steam] = ['5 min per batch of 60', '8 min per batch of 60', '10 min per batch of 40']
  expect(column('hand')).toEqual([dough, filling, 'not measured', '30 seconds each', 'none', steam, '15 seconds each'])
  expect(column('machine')).toEqual([dough, filling, 'not measured', '2 seconds each', '15 min a day', steam, '15 seconds each'])
})

it.each([[0.4, 'under 1 second'], [0.75, 'under 1 second'], [1, '1 second'], [1.4, '1 second'], [1.5, '2 seconds'], [20.6, '21 seconds'], [null, 'not measured']])(
  'says %s seconds as %s', (n, words) => expect(count(n, 'second')).toBe(words))

it('adds up a dumpling exactly', () => {
  // 300 s / 60, 480 s / 60, 3600 s / 120, 600 s / 40, 120 s / 8
  expect(total('hand', shop())).toBe(5 + 8 + 30 + 15 + 15)
  expect(total('machine', shop())).toBe(5 + 8 + 2 + 9 + 15 + 15) // 3600 s / 1800, 900 s / 100
  expect(share(['steam_minutes', 60, 'steamer_capacity'], shop({ steam_minutes: 7 }))).toBe(10.5) // not rounded
})

it('has no number for a step whose setting is missing, or with nothing to divide by, nor a total without it', () => {
  const other = { dough_mix_minutes: null, mix_batch_dumplings: 0, fold_rate_per_hr: 0, qty_per_day: null }
  const [no, steam] = ['not measured', '10 min per batch of 40']
  expect(column('hand', other)).toEqual([no, no, no, no, 'none', steam, '15 seconds each'])
  expect(column('machine', other)).toEqual([no, no, no, '2 seconds each', no, steam, '15 seconds each'])
  expect([total('hand', shop(other)), total('hand', shop({ steam_minutes: null }))]).toEqual([null, null])
})
