// @vitest-environment jsdom
// made-up values only
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { getDecisions } from './api'
import { useLoad } from './useLoad'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const refuse = (status: number, wait?: string) => new Response('{"ok": false, "error": "made-up refusal"}', { status, headers: wait ? { 'Retry-After': wait } : {} })
function Part({ part }: { part: string }) {
  const { data, error } = useLoad(getDecisions, part)
  return <p>{error ?? JSON.stringify(data)}</p>
}
/** one that keeps what it has */
function Kept({ part }: { part: string }) {
  const { data, error } = useLoad(getDecisions, part, true)
  return <p>{JSON.stringify([data, error])}</p>
}

it('asks again by itself once the wait the server asked for is over, and only then', async () => {
  vi.useFakeTimers()
  const answers = [refuse(429, '32'), refuse(429, '5'), new Response('[7]'), refuse(400)]
  const fetch = vi.fn(async () => answers.shift()!)
  vi.stubGlobal('fetch', fetch)
  const pass = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000))
  const { container, rerender } = render(<Part part="a" />)
  const now = () => [container.textContent, fetch.mock.calls.length]
  await pass(31)
  expect(now()).toEqual(['Made-up refusal.', 1])
  await pass(1)
  expect(now()).toEqual(['Made-up refusal.', 2]) // still too soon: it waits again
  await pass(5)
  expect(now()).toEqual(['[7]', 3])
  rerender(<Part part="b" />)
  await pass(600)
  expect(now()).toEqual(['Made-up refusal.', 4]) // any other refusal would only come back
})

it('comes back by itself after a lost connection or a restart', async () => {
  vi.useFakeTimers()
  const answers = [() => { throw new TypeError('made-up drop') }, () => new Response('made-up restart', { status: 503 }), () => new Response('[7]')]
  vi.stubGlobal('fetch', vi.fn(async () => answers.shift()!()))
  const { container } = render(<Part part="a" />)
  await act(() => vi.advanceTimersByTimeAsync(4000))
  expect(container.textContent).toMatch(/Can't reach/)
  for (let i = 0; i < 2; i++) await act(() => vi.advanceTimersByTimeAsync(5000))
  expect(container.textContent).toBe('[7]')
})

it('stops waiting when something else is asked for', async () => {
  vi.useFakeTimers()
  const answers = [refuse(429, '32'), new Response('[7]')]
  const fetch = vi.fn(async () => answers.shift()!)
  vi.stubGlobal('fetch', fetch)
  const { rerender } = render(<Part part="a" />)
  await act(() => vi.advanceTimersByTimeAsync(1000))
  rerender(<Part part="b" />)
  await act(() => vi.advanceTimersByTimeAsync(60_000))
  expect(fetch).toHaveBeenCalledTimes(2)
})

it('keeps what it has when the next load fails, if told to', async () => {
  const answers = [new Response('[7]'), refuse(400)]
  vi.stubGlobal('fetch', vi.fn(async () => answers.shift()!))
  const { container, rerender } = render(<Kept part="a" />)
  await waitFor(() => expect(container.textContent).toBe('[[7],null]'))
  rerender(<Kept part="b" />)
  await waitFor(() => expect(container.textContent).toBe('[[7],"Made-up refusal."]'))
})
