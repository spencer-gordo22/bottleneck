// @vitest-environment jsdom
// made-up values only
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState, type ComponentProps } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { ApplyPlan, type Run } from './ApplyPlan'
import { fakeShop, plan } from './fakeShop'
import { startOver } from './session'
import type { Role, Summary } from './types'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const FROZEN = { mode: 'buy', labor_mode: 'hand' } as const
const MACHINE = { mode: 'make', labor_mode: 'machine' } as const
const onChanged = vi.fn()
/** keeps the run, like the page does */
function Kept(props: Omit<ComponentProps<typeof ApplyPlan>, 'run' | 'onRun'>) {
  const [run, setRun] = useState<Run>({ busy: false, done: [], error: null })
  return <ApplyPlan {...props} run={run} onRun={setRun} />
}
const button = (role: Role | null, summary: Pick<Summary, 'mode' | 'labor_mode'>, best = plan({}).best) =>
  <Kept plan={{ ...plan({}), best }} summary={summary} role={role} assumptions={{}} onChanged={onChanged} onOpen={() => {}} />
const shown = () => screen.getByRole<HTMLButtonElement>('button', { name: /^Switch/ })
const says = () => document.querySelector('.row')!.textContent

it('buys the machine, then switches to making, each saved with why, and shows what changed', async () => {
  const sent = fakeShop()
  const { rerender } = render(button('owner', FROZEN))
  fireEvent.click(shown())
  expect([shown().textContent, shown().disabled]).toEqual(['Switching…', true]) // no second press while it runs
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  rerender(button('owner', MACHINE))
  const reason = 'applied best plan at 100 a day: make with a machine at $0.20 vs buy frozen at $0.50'
  expect(sent.map(([path, body]) => [path, body])).toEqual([
    ['/api/actions/buy_machine', { role: 'owner', reason, inputs: {} }],
    ['/api/actions/switch_mode', { role: 'owner', reason, inputs: { to: 'make' } }],
  ])
  expect(screen.getAllByRole('status').map((s) => s.textContent)).toEqual([expect.stringContaining('Fold'), expect.stringContaining('Ingredient supplier')])
  expect(says()).toBe("Your shop today: folds by machine. That's the best plan.") // and no button
  expect(document.activeElement?.textContent).toBe(says()) // the button had the focus, and is gone
  rerender(button('owner', { ...MACHINE, mode: 'buy' })) // switched back since
  expect(screen.queryAllByRole('status')).toEqual([])
})

it('saves which prices were moved, and how much', async () => {
  const sent = fakeShop()
  const best = plan({})
  render(<Kept plan={{ ...best, shocks: { ...best.shocks, pork: -15, fuel: 50 } }} summary={FROZEN} role="owner" assumptions={{}} onChanged={onChanged} onOpen={() => {}} />)
  fireEvent.click(shown())
  await waitFor(() => expect(sent).toHaveLength(2))
  expect(sent[0][1]).toMatchObject({ reason: expect.stringMatching(/^applied best plan at 100 a day with pork [−-]15%, fuel \+50%: make with/) })
})

it('says what the shop does today, the best plan, and what the button does', () => {
  const HAND = { mode: 'make', labor_mode: 'hand' } as const
  const row = (...args: Parameters<typeof button>) => (cleanup(), render(button(...args)), says())
  expect(row('owner', FROZEN)).toBe('Your shop today: buys frozen. Best plan: machine.Switch to machine')
  expect(shown().disabled).toBe(false)
  expect(row('owner', MACHINE, 'buy')).toBe('Your shop today: folds by machine. Best plan: frozen.Switch to frozen')
  expect(row('owner', FROZEN, 'hand')).toBe('Your shop today: buys frozen. Best plan: hand.Switch to hand')
  expect(row('owner', HAND, 'hand')).toBe("Your shop today: folds by hand. That's the best plan.")
  expect(row(null, FROZEN, 'buy')).toBe("Your shop today: buys frozen. That's the best plan.") // nothing to switch, so nothing about who can
})

it('says a machine you own is not used while you buy frozen, and its button only switches to making', async () => {
  const sent = fakeShop()
  const UNUSED = { mode: 'buy', labor_mode: 'machine' } as const
  const { rerender } = render(button('owner', UNUSED))
  expect(says()).toBe('You own a machine but still buy frozen. Switch to making to use it.Switch to making')
  onChanged.mockClear()
  fireEvent.click(shown())
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  expect(sent.map(([path, body]) => [path, (body as { inputs: unknown }).inputs])).toEqual([['/api/actions/switch_mode', { to: 'make' }]])
  rerender(button('owner', UNUSED, 'buy')) // making would cost more: no advice to switch
  expect(says()).toBe("Your shop today: buys frozen. That's the best plan.")
  rerender(button('owner', UNUSED, 'hand'))
  expect(says()).toBe("Your shop today: buys frozen. Best plan: hand. You own a machine, so you can't switch back to hand.")
})

it('only the owner can press it, and it says so beside it', () => {
  for (const role of [null, 'kitchen_manager', 'prep_cook'] as const) {
    render(button(role, FROZEN))
    expect([says(), shown().disabled]).toEqual(['Your shop today: buys frozen. Best plan: machine.Switch to machineOnly the owner can switch', true])
    cleanup()
  }
})

it('has no button for a plan no action gets to, and says why', () => {
  for (const role of ['owner', null] as const) {
    render(button(role, MACHINE, 'hand'))
    expect(says()).toBe("Your shop today: folds by machine. Best plan: hand. You own a machine, so you can't switch back to hand.")
    cleanup()
    render(button(role, FROZEN, 'mixed'))
    expect(says()).toBe('Your shop today: buys frozen. Best plan: mixed. No button here sets up a mix.')
    cleanup()
  }
})

it('shows a press that is still going, even when the best plan has changed since', () => {
  for (const best of ['buy', 'mixed'] as const) {
    render(<ApplyPlan plan={{ ...plan({}), best }} summary={FROZEN} role="owner" assumptions={{}} run={{ busy: true, done: [], error: null }} onRun={() => {}} onChanged={onChanged} onOpen={() => {}} />)
    expect([shown().textContent, shown().disabled]).toEqual(['Switching…', true])
    cleanup()
  }
})

it('stops when you start over, so the new shop isn’t changed', async () => {
  const sent = fakeShop()
  render(button('owner', FROZEN))
  fireEvent.click(shown())
  startOver()
  await new Promise((r) => setTimeout(r, 20))
  expect(sent.map(([path]) => path)).toEqual(['/api/actions/buy_machine'])
})

it('stops at a step the server refuses, says so until the shop is on the plan, and still reloads', async () => {
  onChanged.mockClear()
  const paths: string[] = []
  vi.stubGlobal('fetch', async (path: string) => (paths.push(path), Response.json({ ok: false, error: 'already has a machine' }, { status: 409 })))
  const { rerender } = render(button('owner', FROZEN))
  fireEvent.click(shown())
  await screen.findByText(/already has a machine/i)
  expect(paths).toEqual(['/api/actions/buy_machine'])
  expect([onChanged.mock.calls.length, shown().disabled]).toEqual([1, false])
  rerender(button('owner', MACHINE)) // got there with the decision buttons
  expect([says(), screen.queryByText(/already has a machine/i)]).toEqual(["Your shop today: folds by machine. That's the best plan.", null])
})
