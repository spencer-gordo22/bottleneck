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
const shown = () => screen.getByRole<HTMLButtonElement>('button', { name: /best plan|Applying/ })

it('buys the machine, then switches to making, each saved with why, and shows what changed', async () => {
  const sent = fakeShop()
  const { rerender } = render(button('owner', FROZEN))
  fireEvent.click(shown())
  expect(shown().disabled).toBe(true) // no second press while it runs
  await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1))
  rerender(button('owner', MACHINE))
  const reason = 'applied best plan at 100 a day: make with a machine at $0.20 vs buy frozen at $0.50'
  expect(sent.map(([path, body]) => [path, body])).toEqual([
    ['/api/actions/buy_machine', { role: 'owner', reason, inputs: {} }],
    ['/api/actions/switch_mode', { role: 'owner', reason, inputs: { to: 'make' } }],
  ])
  expect(screen.getAllByRole('status').map((s) => s.textContent)).toEqual([expect.stringContaining('Fold'), expect.stringContaining('Ingredient supplier')])
  expect([shown().textContent, shown().disabled]).toEqual(['On best plan', true])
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

it('is greyed out, and says why, for a role that can’t do every step', () => {
  render(button(null, FROZEN))
  expect([shown().textContent, shown().disabled]).toEqual(['Apply best plan', true])
  expect(screen.getByTitle(/Pick your role/)).toBeTruthy()
  cleanup()
  render(button('prep_cook', FROZEN))
  expect(shown().disabled).toBe(true)
  expect(screen.getByTitle(/Only the owner/)).toBeTruthy()
  cleanup()
  render(button('owner', MACHINE, 'hand'))
  expect(shown().disabled).toBe(true)
  expect(screen.getByTitle(/no action goes back to folding by hand/)).toBeTruthy()
  cleanup()
  render(button('owner', FROZEN, 'mixed'))
  expect([shown().textContent, shown().disabled]).toEqual(['Apply best plan', true])
  expect(screen.getByTitle(/No button here sets the shop up to fold part by hand/)).toBeTruthy()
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
  expect([shown().textContent, screen.queryByText(/already has a machine/i)]).toEqual(['On best plan', null])
})
