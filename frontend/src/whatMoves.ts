// "What moves this answer": the break-even with one input at a time set to two values, solved by the optimizer.
import { whole } from './format'
import type { Config, Method, OptimizeResult } from './types'
import { LABELS } from './words'

const WINS: Record<Method, string> = { buy: 'frozen wins', hand: 'folding by hand wins', machine: 'the machine still wins', mixed: 'mixed wins' }

/** each input with what it means and its two settings; ours = the weight of one of your dumplings, which switches the
 *  adjustment off, shift = the hours a hand folder is paid at least, staffed = the cheapest plan with the operator paid them too */
export const movers = (ours: number, shift: number, staffed: Pick<OptimizeResult, 'best' | 'qty_per_day'> | null): { name: string; about: string; settings: [string, Config][] }[] => [
  { name: 'Kitchen costs', about: LABELS.rent_energy_per_day, settings: [['$20', { rent_energy_per_day: 20 }], ['$45', { rent_energy_per_day: 45 }]] },
  { name: 'Equal weight', about: 'a frozen dumpling is lighter than yours, so we compare the same weight of food. Without that, one frozen dumpling counts as one of yours', settings: [['yes', {}], ['no', { buy_dumpling_g: ours }]] },
  { name: 'Share passed on', about: 'how much of an ingredient price change the supplier adds to the case price', settings: [['30%', { passthrough_pct: 0.3 }], ['90%', { passthrough_pct: 0.9 }]] },
  { name: 'Operator pay', about: 'the machine operator is existing staff, paid by the minute (my choice)' +
      (staffed ? `. With a hand folder's ${shift}-hour minimum, ${WINS[staffed.best]} at ${whole(staffed.qty_per_day)} a day` : ''),
    settings: [0, shift].map((h) => [h ? `${h}-hour minimum` : 'by the minute', { labor_mode: 'machine', operator_min_shift_hours: h }]) },
  { name: 'Prep cleanup', about: `${LABELS.prep_cleanup_minutes_per_day} (my choice). The machine's operator is paid extra for it`,
    settings: [0, 60].map((m) => [m ? `${m} min` : 'none', { labor_mode: 'machine', prep_cleanup_minutes_per_day: m }]) },
]

/** the menu price 10% down and 10% up, to the cent */
export const pricesAround = (price: number) => [0.9, 1.1].map((x) => Math.max(1, Math.round(price * x * 100)) / 100)

/** the volume where making starts to cost less: by machine, or whichever way gets there first */
export const lowest = ({ hand, machine }: OptimizeResult['break_even_qty'], byMachine: boolean) =>
  byMachine || hand === null ? machine : Math.min(hand, machine ?? hand)

export const breakEven = (q: number | null) => (q === null ? 'never' : whole(q))
