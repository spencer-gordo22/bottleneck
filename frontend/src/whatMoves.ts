// "What moves this answer": the break-even with one input at a time set to two values, from the same cost sweep.
import type { Config } from './types'
import { LABELS, whole } from './words'

/** 100 volumes from 10 to 10,000 a day, closer together at the low end where costs bend most */
export const VOLUMES = [...new Set(Array.from({ length: 100 }, (_, i) => Math.round(10 * 1000 ** (i / 99))))]

/** each input with its two settings; ours = the weight of one of your dumplings, which switches the adjustment off */
export const movers = (ours: number): { name: string; settings: [string, Config][] }[] => [
  { name: LABELS.rent_energy_per_day, settings: [['at $20', { rent_energy_per_day: 20 }], ['at $45', { rent_energy_per_day: 45 }]] },
  { name: 'adjusting for the lighter frozen dumpling', settings: [['with it', {}], ['without it', { buy_dumpling_g: ours }]] },
  { name: 'how much of a price change the supplier passes on', settings: [['at 30%', { passthrough_pct: 0.3 }], ['at 90%', { passthrough_pct: 0.9 }]] },
]

/** a break-even at each of an input's two settings; null = making and buying never cost the same */
export type Moved = { name: string; at: (number | null)[] }

/** how far apart the two break-evens are; having one at one setting only counts as the biggest move */
const spread = ({ at: [a, b] }: Moved) => (a === b ? 0 : a === null || b === null ? Infinity : Math.abs(a - b))

export const breakEven = (q: number | null) => (q === null ? 'no break-even up to 10,000 a day' : `about ${whole(q)} a day`)

export function biggest(rows: Moved[]): string {
  const [first, second] = [...rows].sort((x, y) => (spread(y) > spread(x) ? 1 : spread(y) < spread(x) ? -1 : 0))
  return `The two that move it most are ${first.name} and ${second.name}.`
}
