import { afterEach, describe, expect, it, vi } from 'vitest'
import * as api from './api'
import { ApiError } from './api'
import { onStartOver, sessionId, sessionNotice, startOver } from './session'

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
    fakeFetch(404, { ok: false, error: "no decision '999'" })
    const e = await api.getObject('decision', '999').catch((x: unknown) => x)
    expect(e).toBeInstanceOf(ApiError)
    expect(e).toMatchObject({ message: "no decision '999'", status: 404 })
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

  it('reports an answer that was cut off the same way, never as data', async () => {
    fakeFetch(200, '[{"id": 1, "act')
    await expect(api.getDecisions()).rejects.toMatchObject({ message: expect.stringMatching(/^could not reach the server/), status: 0, wait: 5 })
  })
})

it('has a session id the server takes: 32 random characters, 0-9 and a-f', () => {
  expect(sessionId()).toMatch(/^[0-9a-f]{32}$/)
})

describe('your copy of the shop', () => {
  it('tells the server it has answered for this id before, never on a new id', async () => {
    startOver()
    const calls = fakeFetch(200, [])
    await Promise.all([api.getDecisions(), api.getDecisions()]) // both sent before the first answer
    await api.getDecisions()
    let answer = () => {}
    calls.mockImplementationOnce(() => new Promise((done) => { answer = () => done(Response.json([])) }))
    const late = api.getDecisions()
    startOver()
    await api.getDecisions()
    answer() // about the old id, after the new one is known
    await late
    await api.getDecisions()
    const known = calls.mock.calls.map((c) => ((c as unknown[])[1] as { headers: Record<string, string> }).headers['X-Session-Known'])
    expect(known).toEqual([undefined, undefined, '1', '1', undefined, '1'])
  })

  it('starts over once, with the server’s reason, when several calls find it gone', async () => {
    const moved = vi.fn()
    const stop = onStartOver(moved)
    fakeFetch(404, { ok: false, error: 'a made-up reason', unknown_session: true })
    const answers = await Promise.allSettled([api.getSummary(), api.getDecisions(), api.getAssumptions()])
    stop()
    expect(answers.map((a) => a.status)).toEqual(['rejected', 'rejected', 'rejected'])
    expect([moved.mock.calls.length, sessionNotice()]).toEqual([1, 'a made-up reason'])
  })

  it('keeps it when only something in it isn’t there', async () => {
    const before = sessionId()
    fakeFetch(404, { ok: false, error: "no decision '999'" })
    await api.getObject('decision', '999').catch(() => {})
    expect(sessionId()).toBe(before)
  })
})

describe('routes', () => {
  const who = { role: 'owner' as const, reason: 'r' }
  const cases: [string, () => Promise<unknown>, string, unknown][] = [
    ['getSummary', api.getSummary, '/api/summary', undefined],
    ['getCompetitors', api.getCompetitors, '/api/competitors', undefined],
    ['optimize', () => api.optimize({ qty_per_day: 5 }), '/api/optimize', { qty_per_day: 5 }],
    ['optimizeMany', () => api.optimizeMany([{ qty_per_day: 5 }, {}]), '/api/optimize/many', { plans: [{ qty_per_day: 5 }, {}] }],
    ['getDecisions', api.getDecisions, '/api/decisions', undefined],
    ['getAssumptions', api.getAssumptions, '/api/assumptions', undefined],
    ['getPrices', () => api.getPrices('APUS49A74714'), '/api/prices/APUS49A74714', undefined],
    ['getObjectTypes', api.getObjectTypes, '/api/objects', undefined],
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
    await api.getObject('price_series', 'APUS49A74714')
    expect((fetchMock.mock.calls[0] as unknown[])[0]).toBe('/api/objects/price_series/APUS49A74714')
  })

  it('has a test case for every exported route function', () => {
    const fns = Object.entries(api).filter(([, v]) => typeof v === 'function' && v !== ApiError).map(([k]) => k)
    expect(fns.sort()).toEqual(cases.map(([n]) => n).sort())
  })
})
