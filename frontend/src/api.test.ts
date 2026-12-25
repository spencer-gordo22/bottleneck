import { afterEach, describe, expect, it, vi } from 'vitest'
import * as api from './api'
import { ApiError } from './api'
import { sessionId } from './session'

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
    fakeFetch(200, [{ id: 1, action: 'buy_machine' }])
    await expect(api.getDecisions()).resolves.toEqual([{ id: 1, action: 'buy_machine' }])
  })

  it('throws the server error message and status', async () => {
    fakeFetch(404, { ok: false, error: 'decision 999 not found' })
    const e = await api.reviewDecision(999).catch((x: unknown) => x)
    expect(e).toBeInstanceOf(ApiError)
    expect(e).toMatchObject({ message: 'decision 999 not found', status: 404 })
  })

  it('throws on ok:false even with a 200', async () => {
    fakeFetch(200, { ok: false, error: 'nope' })
    await expect(api.getDecisions()).rejects.toMatchObject({ message: 'nope', status: 200 })
  })

  it('falls back to the status when the body is not json', async () => {
    fakeFetch(502, '<html>bad gateway</html>', 'Bad Gateway')
    await expect(api.getAssumptions()).rejects.toMatchObject({ message: 'request failed: 502 Bad Gateway', status: 502 })
  })

  it('reports an unreachable server as status 0', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('Failed to fetch'))))
    await expect(api.getAssumptions()).rejects.toMatchObject({
      message: 'could not reach the server: Failed to fetch',
      status: 0,
    })
  })
})

it('has a session id the server takes: 32 random characters, 0-9 and a-f', () => {
  expect(sessionId()).toMatch(/^[0-9a-f]{32}$/)
})

describe('routes', () => {
  const who = { role: 'owner' as const, reason: 'r' }
  const cases: [string, () => Promise<unknown>, string, unknown][] = [
    ['getSummary', api.getSummary, '/api/summary', undefined],
    ['getCompetitors', api.getCompetitors, '/api/competitors', undefined],
    ['optimize', () => api.optimize({ qty_per_day: 5 }), '/api/optimize', { qty_per_day: 5 }],
    ['getDecisions', api.getDecisions, '/api/decisions', undefined],
    ['getAssumptions', api.getAssumptions, '/api/assumptions', undefined],
    ['reviewDecision', () => api.reviewDecision(4), '/api/decisions/4/review', undefined],
    ['getObjectTypes', api.getObjectTypes, '/api/objects', undefined],
    ['getObjects', () => api.getObjects('ingredient'), '/api/objects/ingredient', undefined],
    ['getObject', () => api.getObject('ingredient', 'pork', 'owner'), '/api/objects/ingredient/pork?role=owner', undefined],
    ['costSweep', () => api.costSweep({ quantities: [10, 20] }), '/api/cost/sweep', { quantities: [10, 20] }],
    ['simulate', () => api.simulate({ mode: 'machine', seed: 2 }), '/api/simulate', { mode: 'machine', seed: 2 }],
    ['runScenario', () => api.runScenario({ shocks: { pork: 0.2 }, qty_per_day: 100 }), '/api/scenario',
      { shocks: { pork: 0.2 }, qty_per_day: 100 }],
    ['doAction', () => api.doAction('switch_mode', { ...who, inputs: { to: 'buy' } }), '/api/actions/switch_mode',
      { ...who, inputs: { to: 'buy' } }],
    ['approveProposal', () => api.approveProposal(7, who), '/api/proposals/7/approve', who],
    ['rejectProposal', () => api.rejectProposal(7, who), '/api/proposals/7/reject', who],
  ]

  it.each(cases)('%s calls the right route', async (_name, call, path, body) => {
    const fetchMock = fakeFetch(200, { ok: true })
    await call()
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit | undefined]
    expect(url).toBe(path)
    expect(init?.headers).toMatchObject({ 'X-Session': sessionId() }) // every call is about your own shop
    if (body === undefined) {
      expect(init?.method ?? 'GET').toBe('GET')
    } else {
      expect(init?.method).toBe('POST')
      expect(init?.headers).toMatchObject({ 'Content-Type': 'application/json' })
      expect(JSON.parse(init?.body as string)).toEqual(body)
    }
  })

  it('leaves the role off when none is given', async () => {
    const fetchMock = fakeFetch(200, { ok: true })
    await api.getObject('price_series', 'GASREGW')
    expect((fetchMock.mock.calls[0] as unknown[])[0]).toBe('/api/objects/price_series/GASREGW')
  })

  it('has a test case for every exported route function', () => {
    const fns = Object.entries(api).filter(([, v]) => typeof v === 'function' && v !== ApiError).map(([k]) => k)
    expect(fns.sort()).toEqual(cases.map(([n]) => n).sort())
  })
})
