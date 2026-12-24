// One typed function per backend route. Each returns the data or throws ApiError with the server's message.
import type {
  ActionName,
  ActionRequest,
  ActionResult,
  Assumptions,
  Competitors,
  Decision,
  ObjectDetail,
  ObjectList,
  ObjectType,
  ObjectTypes,
  OptimizeRequest,
  OptimizeResult,
  PriceSeries,
  PriceSeriesId,
  ProposalRequest,
  RejectResult,
  Review,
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

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, init)
  } catch (e) {
    throw new ApiError(`could not reach the server: ${e instanceof Error ? e.message : String(e)}`, 0)
  }
  const body: unknown = await res.json().catch(() => null)
  const failed = body !== null && typeof body === 'object' && 'ok' in body && body.ok === false
  if (!res.ok || failed) {
    const error = body !== null && typeof body === 'object' && 'error' in body ? body.error : null
    throw new ApiError(typeof error === 'string' ? error : `request failed: ${res.status} ${res.statusText}`, res.status)
  }
  return body as T
}

const post = <T>(path: string, body: unknown) =>
  request<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

// reads
/** one call for the headline: mode, costs now, break-even, bottleneck, what is still null */
export const getSummary = () => request<Summary>('/api/summary')
export const getDecisions = () => request<Decision[]>('/api/decisions')
/** what other california dumpling places charge a piece */
export const getCompetitors = () => request<Competitors>('/api/competitors')
export const getAssumptions = () => request<Assumptions>('/api/assumptions')
export const getPrices = (series: PriceSeriesId) => request<PriceSeries>(`/api/prices/${series}`)
/** saved expected vs today's prices, same config */
export const reviewDecision = (id: number) => request<Review>(`/api/decisions/${id}/review`)

// the shop as objects (read only)
export const getObjectTypes = () => request<ObjectTypes>('/api/objects')
export const getObjects = (type: ObjectType) => request<ObjectList>(`/api/objects/${type}`)
/** with a role, each action says whether that role may take it */
export const getObject = (type: ObjectType, id: string, role?: Role) =>
  request<ObjectDetail>(`/api/objects/${type}/${encodeURIComponent(id)}${role ? `?role=${role}` : ''}`)

// models (read-only, any role)
export const costSweep = (req: SweepRequest) => post<SweepResult>('/api/cost/sweep', req)
/** one service day: fold -> steam -> serve */
export const simulate = (req: SimulateRequest) => post<SimulationResult>('/api/simulate', req)
/** the best plan: buy, by hand or by machine. anything left out is the shop's own value */
export const optimize = (req: OptimizeRequest) => post<OptimizeResult>('/api/optimize', req)
export const runScenario = (req: ScenarioRequest) => post<ScenarioResult>('/api/scenario', req)

// actions (role-checked and appended to the decision log on the server)
export const doAction = <A extends ActionName>(action: A, req: ActionRequest<A>) =>
  post<ActionResult>(`/api/actions/${action}`, req)
/** owner only: applies the proposal as its action */
export const approveProposal = (id: number, req: ProposalRequest) =>
  post<ActionResult>(`/api/proposals/${id}/approve`, req)
export const rejectProposal = (id: number, req: ProposalRequest) =>
  post<RejectResult>(`/api/proposals/${id}/reject`, req)
