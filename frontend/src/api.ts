// One typed function per backend route. Each returns the data or throws ApiError with the server's message.
import type {
  ActionLogEntry,
  Assumptions,
  CommitBuyRequest,
  CommitBuyResult,
  CommitMakeRequest,
  CommitMakeResult,
  Decision,
  FiveWhysRequest,
  FiveWhysResult,
  Ok,
  Order,
  Quote,
  Run,
  SimulateRequest,
  SimulationResult,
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
export const getOrders = () => request<Order[]>('/api/orders')
export const getQuotes = () => request<Quote[]>('/api/quotes')
export const getRuns = () => request<Run[]>('/api/runs')
export const getDecisions = () => request<Decision[]>('/api/decisions')
export const getActions = () => request<ActionLogEntry[]>('/api/actions')
export const getAssumptions = () => request<Assumptions>('/api/assumptions')

// models (read-only, any role)
export const simulate = (req: SimulateRequest) => post<SimulationResult>('/api/simulate', req)
export const costSweep = (req: SweepRequest) => post<SweepResult>('/api/cost/sweep', req)

// actions (role-checked and logged on the server)
export const commitMake = (req: CommitMakeRequest) => post<CommitMakeResult>('/api/actions/commit_make', req)
export const commitBuy = (req: CommitBuyRequest) => post<CommitBuyResult>('/api/actions/commit_buy', req)
export const logFiveWhys = (req: FiveWhysRequest) => post<FiveWhysResult>('/api/actions/five_whys', req)

/** wipes all orders, runs, decisions and logs, then reseeds */
export const resetDatabase = () => post<Ok>('/api/reset', { confirm: 'reset' })
