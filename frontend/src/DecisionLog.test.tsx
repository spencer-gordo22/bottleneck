// @vitest-environment jsdom
// made-up values only
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { DecisionLog } from './DecisionLog'
import { fakeShop } from './fakeShop'
import type { Decision, Role } from './types'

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
  const before = sent.length
  fireEvent.click(button()) // the browser asks for the reason: a grey button wouldn't say what's missing
  expect([screen.getByRole<HTMLInputElement>('textbox').validity.valueMissing, sent.length]).toEqual([true, before])
  fireEvent.change(screen.getByRole('textbox', { name: 'Why?' }), { target: { value: 'fine' } })
  rerender(page('kitchen_manager')) // the form is not theirs to send
  expect([button().disabled, screen.queryByRole('textbox')]).toEqual([true, null])
  rerender(page('owner'))
  fireEvent.click(button())
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
  expect(sent.at(-1)!.slice(0, 2)).toEqual([`/api/proposals/4/${path}`, { role: 'owner', reason: 'fine' }])
})

it('drops why approving failed once you go for turning it down', async () => {
  fakeShop({ '/api/proposals/4/approve': () => ({ ok: false, error: 'already has a machine' }) })
  render(<DecisionLog log={[{ ...row('made up'), action: 'propose_change', proposal_status: 'proposed', inputs_json: { action: 'buy_machine' } }]} role="owner" onDone={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'fine' } })
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Already has a machine.')
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Approve' })) // not the top of the page
  fireEvent.click(screen.getByRole('button', { name: 'Turn down' }))
  expect(screen.queryByRole('alert')).toBeNull()
})
