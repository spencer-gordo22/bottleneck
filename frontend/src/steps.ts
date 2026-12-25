// Seconds of work or machine time in one dumpling, step by step, worked out from the shop's settings.

/** a time shared by the dumplings made in it: [the setting with the time (null = one hour), seconds in its unit, the setting with the dumplings] */
type Share = [time: string | null, unit: number, made: string]
/** null = nobody has timed it. none = there is no such step this way */
type Step = { name: string; how: string; hand: Share | 'none' | null; machine: Share | null }

const same = (share: Share) => ({ hand: share, machine: share })
const STEPS: Step[] = [
  { name: 'Mix dough', how: "Mixing a batch, shared by its dumplings. Weighing and resting aren't in it.", ...same(['dough_mix_minutes', 60, 'mix_batch_dumplings']) },
  { name: 'Mix filling', how: "Mixing a batch, shared by its dumplings. Weighing and chopping aren't in it.", ...same(['filling_mix_minutes', 60, 'mix_batch_dumplings']) },
  { name: 'Roll wrappers', how: 'No timed source to trust yet. By hand it can take long.', hand: null, machine: null },
  { name: 'Fold', how: 'An hour of folding, shared by the dumplings folded in it.', hand: [null, 3600, 'fold_rate_per_hr'], machine: [null, 3600, 'machine_rate_per_hr'] },
  { name: 'Set up and clean machine', how: "Once a day, shared by the day's dumplings.", hand: 'none', machine: ['machine_setup_clean_hours_per_day', 3600, 'qty_per_day'] },
  { name: 'Steam', how: 'A full steamer, shared by the dumplings in it. A part-full one takes as long, so then it is more for each.', ...same(['steam_minutes', 60, 'steamer_capacity']) },
  { name: 'Serve', how: 'Plating and handing over an order, shared by its dumplings.', ...same(['serve_minutes_per_order', 60, 'dumplings_per_order']) },
]
/** not a step: the time the cost pays for dough, filling and cleanup together */
export const PREP: Share = ['prep_hours_per_day', 3600, 'qty_per_day']

type Value = (key: string) => number | null
/** seconds a dumpling; null when a setting is missing or there are no dumplings to share it */
export function share([time, unit, made]: Share, value: Value): number | null {
  const [much, many] = [time === null ? 1 : value(time), value(made)]
  return much === null || !many ? null : (much * unit) / many
}

/** seconds = null: not modeled. from = the settings it comes from. slowest = no timed step this way takes longer */
export type Time = { seconds: number | null; from: string[]; slowest: boolean }

export function stepTimes(value: Value): { name: string; how: string; hand: Time | 'none'; machine: Time | 'none' }[] {
  const column = (way: 'hand' | 'machine') => {
    const seconds = STEPS.map(({ [way]: s }) => (s === null || s === 'none' ? null : share(s, value)))
    const longest = Math.max(...seconds.map((x) => x ?? 0))
    return STEPS.map(({ [way]: s }, i) => (s === 'none' ? s : { seconds: seconds[i], from: s === null ? [] : [s[0], s[2]].filter((k) => k !== null), slowest: longest > 0 && seconds[i] === longest }))
  }
  const [hand, machine] = [column('hand'), column('machine')]
  return STEPS.map(({ name, how }, i) => ({ name, how, hand: hand[i], machine: machine[i] }))
}
