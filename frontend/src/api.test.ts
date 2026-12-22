import { afterEach, describe, expect, it, vi } from 'vitest'
import * as api from './api'
import { ApiError } from './api'

function fakeFetch(status: number, body: unknown, statusText = '') {
  const fn = vi.fn(async () =>
    new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, statusText }),
  )
  vi.stubGlobal('fetch', fn)
  return fn
}

afterEach(() => vi.unstubAllGlobals())

describe('request handling', () => {
  it('returns parsed data on success', async () => {
    fakeFetch(200, [{ id: 1, status: 'open' }])
    await expect(api.getOrders()).resolves.toEqual([{ id: 1, status: 'open' }])
  })

  it('throws the server error message and status', async () => {
    fakeFetch(404, { ok: false, error: 'order 999 not found' })
    const e = await api.simulate({ order_id: 999 }).catch((x: unknown) => x)
    expect(e).toBeInstanceOf(ApiError)
    expect(e).toMatchObject({ message: 'order 999 not found', status: 404 })
  })

  it('throws on ok:false even with a 200', async () => {
    fakeFetch(200, { ok: false, error: 'nope' })
    await expect(api.getRuns()).rejects.toMatchObject({ message: 'nope', status: 200 })
  })

  it('falls back to the status when the body is not json', async () => {
    fakeFetch(502, '<html>bad gateway</html>', 'Bad Gateway')
    await expect(api.getQuotes()).rejects.toMatchObject({ message: 'request failed: 502 Bad Gateway', status: 502 })
  })

  it('reports an unreachable server as status 0', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))))
    await expect(api.getAssumptions()).rejects.toMatchObject({
      message: 'could not reach the server: Failed to fetch',
      status: 0,
    })
  })
})

describe('routes', () => {
  const who = { actor: 'a', role: 'procurement' as const }
  const cases: [string, () => Promise<unknown>, string, unknown][] = [
    ['getOrders', api.getOrders, '/api/orders', undefined],
    ['getQuotes', api.getQuotes, '/api/quotes', undefined],
    ['getRuns', api.getRuns, '/api/runs', undefined],
    ['getDecisions', api.getDecisions, '/api/decisions', undefined],
    ['getActions', api.getActions, '/api/actions', undefined],
    ['getAssumptions', api.getAssumptions, '/api/assumptions', undefined],
    ['simulate', () => api.simulate({ order_id: 1, seed: 2 }), '/api/simulate', { order_id: 1, seed: 2 }],
    ['costSweep', () => api.costSweep({ order_id: 1, quote_id: 3, quantities: [10, 20] }), '/api/cost/sweep',
      { order_id: 1, quote_id: 3, quantities: [10, 20] }],
    ['commitMake', () => api.commitMake({ ...who, role: 'production_manager', order_id: 1, reason: 'r' }),
      '/api/actions/commit_make', { ...who, role: 'production_manager', order_id: 1, reason: 'r' }],
    ['commitBuy', () => api.commitBuy({ ...who, order_id: 1, quote_id: 3, reason: 'r' }),
      '/api/actions/commit_buy', { ...who, order_id: 1, quote_id: 3, reason: 'r' }],
    ['logFiveWhys', () => api.logFiveWhys({ ...who, decision_id: 1, problem: 'p', why1: 'w' }),
      '/api/actions/five_whys', { ...who, decision_id: 1, problem: 'p', why1: 'w' }],
    ['resetDatabase', api.resetDatabase, '/api/reset', { confirm: 'reset' }],
  ]

  it.each(cases)('%s calls the right route', async (_name, call, path, body) => {
    const fetchMock = fakeFetch(200, { ok: true })
    await call()
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit | undefined]
    expect(url).toBe(path)
    if (body === undefined) {
      expect(init?.method ?? 'GET').toBe('GET')
    } else {
      expect(init?.method).toBe('POST')
      expect(init?.headers).toEqual({ 'Content-Type': 'application/json' })
      expect(JSON.parse(init?.body as string)).toEqual(body)
    }
  })

  it('has a test case for every exported route function', () => {
    const fns = Object.entries(api).filter(([, v]) => typeof v === 'function' && v !== ApiError).map(([k]) => k)
    expect(fns.sort()).toEqual(cases.map(([n]) => n).sort())
  })
})
