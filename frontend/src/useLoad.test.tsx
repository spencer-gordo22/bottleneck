// @vitest-environment jsdom
// made-up values only
import { act, cleanup, render } from '@testing-library/react'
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

it('asks again by itself once the wait the server asked for is over, and only then', async () => {
  vi.useFakeTimers()
  const answers = [refuse(429, '32'), refuse(429, '5'), new Response('[7]'), refuse(400)]
  const fetch = vi.fn(async () => answers.shift()!)
  vi.stubGlobal('fetch', fetch)
  const pass = (seconds: number) => act(() => vi.advanceTimersByTimeAsync(seconds * 1000))
  const { container, rerender } = render(<Part part="a" />)
  const now = () => [container.textContent, fetch.mock.calls.length]
  await pass(31)
  expect(now()).toEqual(['made-up refusal', 1])
  await pass(1)
  expect(now()).toEqual(['made-up refusal', 2]) // still too soon: it waits again
  await pass(5)
  expect(now()).toEqual(['[7]', 3])
  rerender(<Part part="b" />)
  await pass(600)
  expect(now()).toEqual(['made-up refusal', 4]) // any other refusal would only come back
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
