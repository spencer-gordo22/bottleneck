// @vitest-environment jsdom
// made-up values only
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { DecisionLog } from './DecisionLog'
import { fakeShop } from './fakeShop'
import type { Decision, Review, ReviewSide, Role } from './types'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const row = (reason: string): Decision => ({ id: 4, action: 'switch_mode', role: 'owner', at: '2030-01-02 10:00:00', reason,
  status: 'applied', proposal_id: null, inputs_json: { to: 'buy' }, changes_json: {}, config_json: {}, prices_json: {},
  expected_json: { status: 'not_computed', missing: [] } })
const html = (reason: string) => renderToStaticMarkup(<DecisionLog log={[row(reason)]} role={null} onDone={() => {}} />)

it('opens the reason behind each decision', () => {
  expect(html('the made up supplier raised prices')).toMatch(/aria-label="Why\? Decision #4"[^>]*title="the made up supplier raised prices">why\?</)
})

const side = (expected: number | null, actual: number | null): ReviewSide => ({ expected, actual, difference: expected === null || actual === null ? null : actual - expected })
const at = (value: number) => ({ made_up_series: { date: '2030-01-01', value } })
it.each<[string, Partial<Review>, string[], boolean]>([
  ['the same prices', {}, ['$0.40 a dumpling', '$0.40 a dumpling', '$0.50 a dumpling', '$0.50 a dumpling'], true],
  ['the same prices and a missing cost', { buy: side(null, null), cheaper_then: null, cheaper_now: null }, ['$0.40 a dumpling', '$0.40 a dumpling', '—', '—'], true],
  ['a price that moved the costs by less than a cent', { prices_now: at(2.01), make: side(0.4, 0.401), buy: side(0.5, 0.501) },
    ['$0.40 a dumpling', '$0.40 a dumpling', '$0.00', '$0.50 a dumpling', '$0.50 a dumpling', '$0.00'], false],
  ['the same latest prices but another cost', { make: side(0.4, 0.45) },
    ['$0.40 a dumpling', '$0.45 a dumpling', '+$0.05', '$0.50 a dumpling', '$0.50 a dumpling', '$0.00'], false],
])('checks a decision against %s', async (_, today, costs, same) => {
  const review: Review = { ok: true, decision_id: 4, action: 'switch_mode', qty_per_day: 100, make: side(0.4, 0.4), buy: side(0.5, 0.5),
    cheaper_then: 'make', cheaper_now: 'make', flipped: false, prices_then: at(2), prices_now: at(2), notes: [], ...today }
  fakeShop({ '/api/decisions/4/review': () => review })
  render(<DecisionLog log={[row('made up')]} role={null} onDone={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: /^Check decision #4/ }))
  await screen.findByText('Same answer as then?')
  expect([...document.querySelectorAll('.review td.num')].map((c) => c.textContent)).toEqual(costs)
  expect(screen.queryByText('Same prices as when decided, no change.') !== null).toBe(same)
  expect(screen.queryByText('Change') !== null).toBe(!same)
  screen.getByText(review.cheaper_now === null ? /^Can't tell yet/ : /^Yes\. Making your own was cheaper then/)
})

it.each([['Approve', 'approve'], ['Turn down', 'reject']])('%s is for the owner, and goes in the name of the role that is picked', async (name, path) => {
  const sent = fakeShop({ [`/api/proposals/4/${path}`]: () => ({ ok: true }) })
  const onDone = vi.fn()
  const asked: Decision = { ...row('made up'), action: 'propose_change', role: 'prep_cook', status: 'proposed', proposal_status: 'proposed', inputs_json: { action: 'buy_machine' } }
  const page = (role: Role | null) => <DecisionLog log={[asked]} role={role} onDone={onDone} />
  const button = () => screen.getByRole<HTMLButtonElement>('button', { name })
  const { rerender } = render(page('prep_cook'))
  expect([button().disabled, button().parentElement!.title]).toEqual([true, 'Only the owner can do this.'])
  expect(screen.getByRole('button', { name: /Greyed out/ }).title).toBe('Only the owner can do this.') // for anyone who can't hover

  rerender(page('owner'))
  fireEvent.click(button())
  expect(document.activeElement).toBe(screen.getByRole('textbox')) // the button is gone, so the focus goes on
  fireEvent.change(screen.getByRole('textbox', { name: 'Why?' }), { target: { value: 'fine' } })
  rerender(page('kitchen_manager')) // the form is not theirs to send
  expect([button().disabled, screen.queryByRole('textbox')]).toEqual([true, null])
  rerender(page('owner'))
  fireEvent.click(button())
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
  expect(sent.at(-1)!.slice(0, 2)).toEqual([`/api/proposals/4/${path}`, { role: 'owner', reason: 'fine' }])
})
