// @vitest-environment jsdom
// made-up values only
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { DecisionLog } from './DecisionLog'
import { fakeShop } from './fakeShop'
import type { Decision, Role } from './types'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const row = (reason: string): Decision => ({ id: 4, action: 'switch_mode', role: 'owner', at: '2030-01-02 10:00:00', reason,
  status: 'applied', proposal_id: null, inputs_json: { to: 'buy' }, changes_json: {}, config_json: {}, prices_json: {},
  expected_json: { status: 'not_computed', missing: [] } })
const show = (reason: string) => render(<DecisionLog log={[row(reason)]} role={null} onDone={() => {}} onRefused={() => {}} />).container.querySelector('td:nth-child(4)')!

it('shows the reason behind each decision, under its header', () => {
  const said = 'applied best plan at 200 a day: made up words, about as long as the ones the page writes by itself' // 98 letters
  const cell = show(said)
  expect([cell.innerHTML, screen.getAllByRole('columnheader')[3].textContent]).toEqual([said, 'Why'])
})

it.each([
  ['at a word', 'made up '.repeat(60).trim(), `${'made up '.repeat(15).trim()}…`],
  ['anywhere in one long word', '🥟'.repeat(250), `${'🥟'.repeat(120)}…`],
  ['at a line break', `${'x'.repeat(90)}\n${'y'.repeat(90)}`, `${'x'.repeat(90)}…`],
])('cuts a long reason %s, and a click opens and closes the rest', async (_, reason, start) => {
  const cell = show(reason)
  const [fold, summary] = [cell.querySelector('details')!, cell.querySelector('summary')!]
  expect([fold.open, summary.textContent, summary.nextSibling!.textContent]).toEqual([false, start, reason])
  await userEvent.click(summary)
  expect(fold.open).toBe(true)
  await userEvent.click(summary)
  expect(fold.open).toBe(false)
})

it.each([['America/Los_Angeles', '1/1/30, 23:30'], ['Asia/Tokyo', '1/2/30, 16:30']])('shows when in your own time zone: in %s it was %s', (zone, local) => {
  vi.stubEnv('TZ', zone)
  const { container } = render(<DecisionLog log={[{ ...row('made up'), at: '2030-01-02 07:30:00' }]} role={null} onDone={() => {}} onRefused={() => {}} />) // utc, from the server
  expect(container.querySelector('td')!.textContent).toBe(`#4 · ${local}`)
})

it('has a column for the owner only once something was suggested, and it says how that went', () => {
  const asked = (id: number, proposal_status: Decision['proposal_status']): Decision => ({ ...row('made up'), id, action: 'propose_change', proposal_status, inputs_json: { action: 'buy_machine' } })
  const table = (log: Decision[]) => {
    cleanup()
    const { container } = render(<DecisionLog log={log} role="owner" onDone={() => {}} onRefused={() => {}} />)
    return [...container.querySelectorAll('tr')].map((r) => [...r.children].slice(2).map((c) => c.textContent))
  }
  expect(table([row('made up')])).toEqual([['What', 'Why'], ['Switch to buying', 'made up']])
  expect(table([asked(7, 'proposed'), asked(6, 'approved'), asked(5, 'rejected'), row('made up')])).toEqual([
    ['What', 'Why', "Owner's answer"],
    ['Suggest: buy machine', 'made up', 'waiting for the ownerApproveTurn down'],
    ['Suggest: buy machine', 'made up', 'approved'],
    ['Suggest: buy machine', 'made up', 'turned down'],
    ['Switch to buying', 'made up', ''],
  ])
  expect(table([asked(6, 'rejected')])[0]).toContain("Owner's answer") // also with none left to answer
})

it.each([['Approve', 'approve'], ['Turn down', 'reject']])('%s is for the owner, and goes in the name of the role that is picked', async (name, path) => {
  const sent = fakeShop({ [`/api/proposals/4/${path}`]: () => ({ ok: true }) })
  const onDone = vi.fn()
  const asked: Decision = { ...row('made up'), action: 'propose_change', role: 'prep_cook', status: 'proposed', proposal_status: 'proposed', inputs_json: { action: 'buy_machine' } }
  const page = (role: Role | null) => <DecisionLog log={[asked]} role={role} onDone={onDone} onRefused={() => {}} />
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
  expect(sent.at(-1)!.slice(0, 2)).toEqual([`/api/proposals/4/${path}`, { role: 'owner', reason: 'fine', request_id: expect.stringMatching(/^[0-9a-f]{32}$/) }])
})

it.each<[string, Decision['expected_json'], string]>([
  ['both costs', { status: 'computed', qty_per_day: 1200, make_per_dumpling: 0.3, buy_per_dumpling: 0.5, cheaper: 'make', break_even_qty: 90, notes: [] },
    'If you approve: making costs $0.30 each, frozen $0.50, before any price shocks. Worked out when it was suggested.'],
  ['no frozen cost', { status: 'computed', qty_per_day: 1200, make_per_dumpling: 0.3, buy_per_dumpling: null, cheaper: null, break_even_qty: null, notes: [] },
    'If you approve: making costs $0.30 each, before any price shocks. Worked out when it was suggested.'],
  ['nothing worked out', { status: 'not_computed', missing: ['wage_hr'] }, ''],
])('shows the owner what the suggestion was worked out to cost, while they answer it: %s', (_, expected_json, line) => {
  fakeShop({})
  const { container } = render(<DecisionLog log={[{ ...row('made up'), action: 'propose_change', proposal_status: 'proposed', inputs_json: { action: 'buy_machine' }, expected_json }]} role="owner" onDone={() => {}} onRefused={() => {}} />)
  for (const name of ['Approve', 'Turn down']) {
    fireEvent.click(screen.getByRole('button', { name }))
    expect(container.querySelector('form p')?.textContent ?? '').toBe(line)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  }
})

it('keeps the reason for an answer when the connection drops, and sends the same request again', async () => {
  let down = true
  const sent = fakeShop({ '/api/proposals/4/approve': () => { if (down) throw new TypeError('a made-up drop'); return { ok: true } } })
  const onDone = vi.fn()
  render(<DecisionLog log={[{ ...row('made up'), action: 'propose_change', proposal_status: 'proposed', inputs_json: { action: 'buy_machine' } }]} role="owner" onDone={onDone} onRefused={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'fine' } })
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
  expect((await screen.findByRole('alert')).textContent).toBe("Couldn't save, check your connection and try again.")
  expect(screen.getByRole<HTMLInputElement>('textbox').value).toBe('fine')
  down = false
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
  await waitFor(() => expect(onDone).toHaveBeenCalledTimes(1))
  const [first, again] = sent.filter(([path]) => path.endsWith('approve')).map(([, body]) => body)
  expect(again).toEqual(first)
})

it('takes a second press before the first answer is in as the same request, not as an error', async () => {
  const waiting: (() => void)[] = []
  let saved: string | undefined
  const sent = fakeShop({ '/api/proposals/4/approve': async ({ request_id }: { request_id: string }) => {
    await new Promise<void>((answer) => waiting.push(answer))
    return request_id === (saved ??= request_id) ? { ok: true } : { ok: false, error: 'already approved' } // like the server
  } })
  const onDone = vi.fn()
  render(<DecisionLog log={[{ ...row('made up'), action: 'propose_change', proposal_status: 'proposed', inputs_json: { action: 'buy_machine' } }]} role="owner" onDone={onDone} onRefused={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'fine' } })
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
  await waitFor(() => expect(waiting.length).toBe(2))
  const [first, again] = sent.filter(([path]) => path.endsWith('approve')).map(([, body]) => body)
  expect(again).toEqual(first) // the request_id too
  for (const [i, answer] of waiting.entries()) {
    answer()
    await waitFor(() => expect(onDone).toHaveBeenCalledTimes(i + 1))
    expect(screen.queryByRole('alert')).toBeNull()
  }
})

it('puts the focus on the answer when the buttons that had it go away, as the shop turned out to have one', () => {
  const page = (proposal_status: Decision['proposal_status']) =>
    <DecisionLog log={[{ ...row('made up'), action: 'propose_change', proposal_status, inputs_json: { action: 'buy_machine' } }]} role="owner" onDone={() => {}} onRefused={() => {}} />
  const { rerender } = render(page('proposed'))
  screen.getByRole('button', { name: 'Approve' }).focus() // where Cancel leaves it
  rerender(page('approved'))
  expect(document.activeElement).toBe(screen.getByText('approved'))
})

it('drops why approving failed once you go for turning it down', async () => {
  fakeShop({ '/api/proposals/4/approve': () => ({ ok: false, error: 'already has a machine' }) })
  render(<DecisionLog log={[{ ...row('made up'), action: 'propose_change', proposal_status: 'proposed', inputs_json: { action: 'buy_machine' } }]} role="owner" onDone={() => {}} onRefused={() => {}} />)
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'fine' } })
  fireEvent.click(screen.getByRole('button', { name: 'Approve' }))
  expect((await screen.findByRole('alert')).textContent).toContain('Already has a machine.')
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
  expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Approve' })) // not the top of the page
  fireEvent.click(screen.getByRole('button', { name: 'Turn down' }))
  expect(screen.queryByRole('alert')).toBeNull()
})
