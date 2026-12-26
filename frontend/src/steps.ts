// How long each step takes, said the way a cook would, worked out from the shop's settings.
import { whole } from './format'

/** a time shared by the dumplings made in it: [the setting with the time (null = one hour), seconds in its unit, the setting with the dumplings] */
type Share = [time: string | null, unit: number, made: string]
/** null = nobody has timed it. none = there is no such step this way */
type Time = Share | 'none' | null
/** a batch and a day are in minutes, a step done one by one in seconds */
type Step = { name: string; how: string; per: 'batch' | 'day' | 'each'; hand: Time; machine: Time }

const same = (time: Time) => ({ hand: time, machine: time })
export const STEPS: Step[] = [
  { name: 'Mix dough', how: 'Mixing only, not weighing or resting.', per: 'batch', ...same(['dough_mix_minutes', 60, 'mix_batch_dumplings']) },
  { name: 'Mix filling', how: 'Mixing only, not weighing or chopping.', per: 'batch', ...same(['filling_mix_minutes', 60, 'mix_batch_dumplings']) },
  { name: 'Roll wrappers', how: 'No timed source to trust yet. By hand it can take long.', per: 'each', ...same(null) },
  { name: 'Fold', how: 'One hour, shared by the dumplings folded in it.', per: 'each', hand: [null, 3600, 'fold_rate_per_hr'], machine: [null, 3600, 'machine_rate_per_hr'] },
  { name: 'Machine setup, cleaning', how: 'Once a day, however many you make.', per: 'day', hand: 'none', machine: ['machine_setup_clean_hours_per_day', 3600, 'qty_per_day'] },
  { name: 'Steam', how: 'A full steamer. A part-full one takes as long.', per: 'batch', ...same(['steam_minutes', 60, 'steamer_capacity']) },
  { name: 'Serve', how: 'Plating and handing over an order, shared by its dumplings.', per: 'each', ...same(['serve_minutes_per_order', 60, 'dumplings_per_order']) },
]

type Value = (key: string) => number | null
/** seconds a dumpling; null when a setting is missing or there are no dumplings to share it */
export function share([time, unit, made]: Share, value: Value): number | null {
  const [much, many] = [time === null ? 1 : value(time), value(made)]
  return much === null || !many ? null : (much * unit) / many
}

const NOT = 'not measured'
/** in whole ones: 10 min, 1 second, 2 seconds */
export const count = (n: number | null, unit: 'min' | 'second') =>
  n === null ? NOT : n < 1 ? `under 1 ${unit}` : `${whole(n)} ${unit}${unit === 'min' || Math.round(n) === 1 ? '' : 's'}`

/** a step's time in words */
export function said(per: Step['per'], time: Share | null, value: Value): string {
  const each = time && share(time, value)
  if (time === null || each === null) return NOT
  if (per === 'each') return `${count(each, 'second')} each`
  const [key, unit, made] = time
  return count((value(key!)! * unit) / 60, 'min') + (per === 'day' ? ' a day' : ` per batch of ${whole(value(made)!)}`)
}

/** seconds a dumpling, every timed step added up; null when one of them is missing */
export const total = (way: 'hand' | 'machine', value: Value) =>
  STEPS.map((s) => s[way]).filter((t) => t !== null && t !== 'none').map((t) => share(t, value))
    .reduce((sum, s) => (sum === null || s === null ? null : sum + s), 0)
