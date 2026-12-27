// How long each step takes, said the way a cook would, worked out from the shop's settings.
import { whole } from './format'

/** a time shared by the dumplings made in it: [the setting with the time (null = one hour), seconds in its unit, the setting with the dumplings (null = it isn't shared)] */
type Share = [time: string | null, unit: number, made: string | null]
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
  { name: 'Machine setup, cleaning', how: 'Once a day, however many you make.', per: 'day', hand: 'none', machine: ['machine_setup_clean_hours_per_day', 3600, null] },
  { name: 'Steam', how: 'A full steamer. A part-full one takes as long.', per: 'batch', ...same(['steam_minutes', 60, 'steamer_capacity']) },
  { name: 'Serve', how: 'Plating and handing over an order, shared by its dumplings.', per: 'each', ...same(['serve_minutes_per_order', 60, 'dumplings_per_order']) },
]

type Value = (key: string) => number | null
/** in seconds; null when a setting is missing or there are no dumplings to share it */
export function share([time, unit, made]: Share, value: Value): number | null {
  const [much, many] = [time, made].map((k) => (k === null ? 1 : value(k)))
  return much === null || !many ? null : (much * unit) / many
}

/** the settings of the prep a day: the minutes that never change, then the mixing */
export const PREP = ['prep_cleanup_minutes_per_day', 'dough_mix_minutes', 'filling_mix_minutes', 'mix_batch_dumplings']
/** minutes of prep for this many dumplings a day, as in the cost: a part batch counts for its share */
export function prepMinutes(value: Value, qty: number | null): number | null {
  const [cleanup, dough, filling, batch] = PREP.map(value)
  return cleanup === null || dough === null || filling === null || !batch || qty === null ? null : cleanup + (qty * (dough + filling)) / batch
}

const NOT = 'not measured'
/** in whole ones: 10 min, 21 s, 1 second, 2 seconds */
export const count = (n: number | null, unit: 'min' | 's' | 'second') =>
  n === null ? NOT : n < 1 ? `under 1 ${unit}` : `${whole(n)} ${unit}${unit !== 'second' || Math.round(n) === 1 ? '' : 's'}`

/** a step's time in words */
export function said(per: Step['per'], time: Share | null, value: Value): string {
  const each = time && share(time, value)
  if (time === null || each === null) return NOT
  if (per === 'each') return `${count(each, 'second')} each`
  const [key, unit, made] = time
  return count((value(key!)! * unit) / 60, 'min') + (made === null ? ' a day' : ` per batch of ${whole(value(made)!)}`)
}
