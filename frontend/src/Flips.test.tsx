// made-up values only. renders to plain html with react-dom/server: no browser or extra test library
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { Flips } from './Flips'
import type { OptimizeResult } from './types'

const flips = { operator_hours: 2.41, machine_rate_per_hr: 1104.9, under_qty: { qty: 40.6, to: 'buy' as const } }
const best = { qty_per_day: 90, best: 'machine', runner_up: 'buy', breakdown: { machine: { folding: 0.03, prep: 0.01 } }, flips } as OptimizeResult
const html = (p: Partial<OptimizeResult> = {}) => renderToStaticMarkup(<Flips p={{ ...best, ...p }} wage={2} from={(k) => `from ${k}`} />)
const line = (p?: Partial<OptimizeResult>) => html(p).replace(/<[^>]+>/g, '').replace(/\u00a0/g, ' ')

it('says what would make another plan win, and nothing when nothing would', () => {
  expect(line()).toBe('Flips to frozen if: operator ≥ 2.5 h/day · machine &lt; 1,104/hr · under 41/day.')
  expect(line({ flips: { operator_hours: null, machine_rate_per_hr: null, under_qty: null } })).toBe('')
})

it('names another plan that wins at the lower volume', () => {
  expect(line({ runner_up: 'hand' })).toBe('Flips to folding by hand if: operator ≥ 2.5 h/day · machine &lt; 1,104/hr. To frozen under 41/day.')
})

it('shows only the parts there are', () => {
  const none = { operator_hours: null, machine_rate_per_hr: null }
  expect(line({ best: 'hand', runner_up: 'machine', flips: { ...flips, ...none } })).toBe('Flips to frozen if: under 41/day.')
  expect(line({ flips: { ...flips, under_qty: null } })).toBe('Flips to frozen if: operator ≥ 2.5 h/day · machine &lt; 1,104/hr.')
  expect(line({ flips: { ...flips, machine_rate_per_hr: 0.5, under_qty: null } })).toBe('Flips to frozen if: operator ≥ 2.5 h/day.') // not "< 0/hr"
  expect(line({ flips: { ...flips, operator_hours: 3 } })).toContain('≥ 3 h/day')
  expect(line({ flips: { ...flips, operator_hours: 24.1 } })).toBe('Flips to frozen if: machine &lt; 1,104/hr · under 41/day.') // a day has 24
})

it('explains each number, with its sources', () => {
  const tips = html()
  // (0.03 + 0.01) a dumpling x 90 a day / 2 an hour
  expect(tips).toMatch(/title="At 90 dumplings a day the operator is paid 1\.8 hours a day now, for prep, setup and cleaning, and folding\. At about 2\.41 the machine costs the same as frozen\.[^"]*from prep_hours_per_day\n[^"]*from wage_hr">operator/)
  expect(tips).toMatch(/title="The machine&#x27;s speed is the vendor&#x27;s claim, not tested\. At about 1,104\.9 dumplings an hour[^"]*from machine_rate_per_hr">machine/)
  expect(tips).toMatch(/title="At about 40\.6 dumplings a day, frozen and the machine cost the same\.[^"]*from qty_per_day">under/)
})
