// "What moves this answer": the break-even with one input at a time set to two values, solved by the optimizer.
import { whole } from './format'
import type { Config, Method, OptimizeResult } from './types'
import { LABELS } from './words'

const WINS: Record<Method, string> = { buy: 'frozen wins', hand: 'folding by hand wins', machine: 'the machine still wins', mixed: 'a hand and machine mix wins' }

/** each input with what it means and its two settings; ours = the weight of one of your dumplings, which switches the
 *  adjustment off, shift = the hours a hand folder is paid at least, staffed = the best plan with the operator paid them too */
export const movers = (ours: number, shift: number, staffed: Pick<OptimizeResult, 'best' | 'qty_per_day'> | null): { name: string; about: string; settings: [string, Config][] }[] => [
  { name: 'Extra kitchen costs', about: `${LABELS.rent_energy_per_day}, at $20 and at $45`, settings: [['$20', { rent_energy_per_day: 20 }], ['$45', { rent_energy_per_day: 45 }]] },
  { name: 'Weight match', about: 'a frozen dumpling weighs less than yours, so buying is priced for the same weight of food. without it, one frozen dumpling counts as one of yours', settings: [['with', {}], ['without', { buy_dumpling_g: ours }]] },
  { name: 'Supplier passthrough', about: 'how much of a change in ingredient prices the supplier adds to the case price', settings: [['30%', { passthrough_pct: 0.3 }], ['90%', { passthrough_pct: 0.9 }]] },
  { name: 'Operator min. shift', about: 'machine operator is existing staff paid by the minute (my choice)' +
      (staffed ? `. With the same ${shift}-hour minimum as a hand folder, ${WINS[staffed.best]} at ${whole(staffed.qty_per_day)}/day` : ''),
    settings: [0, shift].map((h) => [h ? `${h} hr` : 'none', { labor_mode: 'machine', operator_min_shift_hours: h }]) },
  { name: 'Prep hours', about: `${LABELS.prep_hours_per_day} (my choice), extra pay for the machine's operator`,
    settings: [0, 2].map((h) => [`${h} h`, { labor_mode: 'machine', prep_hours_per_day: h }]) },
]

/** the menu price 10% down and 10% up, to the cent */
export const pricesAround = (price: number) => [0.9, 1.1].map((x) => Math.max(1, Math.round(price * x * 100)) / 100)

/** the volume where making starts to cost less: by machine, or whichever way gets there first */
export const lowest = ({ hand, machine }: OptimizeResult['break_even_qty'], byMachine: boolean) =>
  byMachine || hand === null ? machine : Math.min(hand, machine ?? hand)

export const breakEven = (q: number | null) => (q === null ? 'never' : whole(q))
