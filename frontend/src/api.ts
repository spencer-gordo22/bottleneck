// One typed function per backend route. Each returns the data or throws ApiError with the server's message.
import { sessionId, startOver } from './session'
import type {
  ActionName,
  ActionRequest,
  ActionResult,
  Assumptions,
  Competitors,
  Decision,
  ObjectDetail,
  ObjectType,
  ObjectTypes,
  OptimizeManyResult,
  OptimizeRequest,
  OptimizeResult,
  PriceSeries,
  PriceSeriesId,
  ProposalRequest,
  RejectResult,
  Role,
  ScenarioRequest,
  ScenarioResult,
  SimulateRequest,
  SimulationResult,
  Summary,
  SweepRequest,
  SweepResult,
} from './types'

export class ApiError extends Error {
  /** http status; 0 when the server could not be reached */
  status: number
  /** seconds until it's worth asking again: what the server said (too many requests this minute), or a few when it's out of reach */
  wait: number

  constructor(message: string, status: number, wait = 0) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.wait = wait
  }
}

const AWAY = 5 // s, for a lost connection or a server that's restarting
let known: string | null = null // the session id the server last answered for, so it has a copy

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const session = sessionId()
  let res: Response
  try {
    res = await fetch(path, { ...init, headers: { ...init?.headers, 'X-Session': session, ...(known === session && { 'X-Session-Known': '1' }) } })
  } catch (e) {
    throw new ApiError(`could not reach the server: ${e instanceof Error ? e.message : String(e)}`, 0, AWAY)
  }
  const body: unknown = await res.json().catch(() => null)
  // no route answers null: the connection dropped partway through
  if (res.ok && body === null) throw new ApiError('could not reach the server: the answer was cut off', 0, AWAY)
  const failed = body !== null && typeof body === 'object' && 'ok' in body && body.ok === false
  const current = session === sessionId() // a late answer about the shop before you started over changes nothing
  if (!res.ok || failed) {
    const error = body !== null && typeof body === 'object' && 'error' in body ? body.error : null
    const message = typeof error === 'string' ? error : `request failed: ${res.status} ${res.statusText}`
    const gone = res.status === 404 && body !== null && typeof body === 'object' && 'unknown_session' in body && body.unknown_session === true
    if (gone && current) startOver(message)
    throw new ApiError(message, res.status, Number(res.headers.get('Retry-After')) || (res.status >= 502 ? AWAY : 0))
  }
  if (current) known = session
  return body as T
}

const post = <T>(path: string, body: unknown) =>
  request<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

// reads
/** what the shop does now, and where making starts to cost less */
export const getSummary = () => request<Summary>('/api/summary')
export const getDecisions = () => request<Decision[]>('/api/decisions')
/** what other los angeles dumpling places charge a piece */
export const getCompetitors = () => request<Competitors>('/api/competitors')
/** every saved reading of one price, oldest first */
export const getPrices = (series: PriceSeriesId) => request<PriceSeries>(`/api/prices/${series}`)
export const getAssumptions = () => request<Assumptions>('/api/assumptions')

// the shop as objects (read only)
export const getObjectTypes = () => request<ObjectTypes>('/api/objects')
/** with a role, each action says whether that role may take it */
export const getObject = (type: ObjectType, id: string, role?: Role) =>
  request<ObjectDetail>(`/api/objects/${type}/${encodeURIComponent(id)}${role ? `?role=${role}` : ''}`)

// models (read-only, any role)
export const costSweep = (req: SweepRequest) => post<SweepResult>('/api/cost/sweep', req)
/** 30 service days, through the stations in the shop's order */
export const simulate = (req: SimulateRequest) => post<SimulationResult>('/api/simulate', req)
/** the cheapest plan: buy, by hand or by machine. anything left out is the shop's own value */
export const optimize = (req: OptimizeRequest) => post<OptimizeResult>('/api/optimize', req)
/** up to 12 cheapest plans in one request, in order. one that can't be worked out refuses them all */
export const optimizeMany = async (plans: OptimizeRequest[]) => (await post<OptimizeManyResult>('/api/optimize/many', { plans })).results
export const runScenario = (req: ScenarioRequest) => post<ScenarioResult>('/api/scenario', req)

// actions (role-checked and appended to the decision log on the server)
export const doAction = <A extends ActionName>(action: A, req: ActionRequest<A>) =>
  post<ActionResult>(`/api/actions/${action}`, req)
/** owner only: applies the proposal as its action */
export const approveProposal = (id: number, req: ProposalRequest) =>
  post<ActionResult>(`/api/proposals/${id}/approve`, req)
export const rejectProposal = (id: number, req: ProposalRequest) =>
  post<RejectResult>(`/api/proposals/${id}/reject`, req)
