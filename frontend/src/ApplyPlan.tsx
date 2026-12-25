// One button that takes your shop to the best plan with the same actions as the decision buttons, each checked and logged.
import { doAction } from './api'
import { WhatChanged, WhyGrey } from './Decisions'
import { money, whole } from './format'
import { stepsTo } from './plan'
import { sessionId } from './session'
import type { ActionName, ActionRequest, ActionResult, Assumptions, Method, ObjectRef, OptimizeResult, Role, Summary } from './types'
import { Problem } from './ui'
import { blockedReason, movedPrices, PLAN, problem } from './words'

/** one press of the button: still going, what it changed, what went wrong */
export type Run = { busy: boolean; done: ActionResult[]; error: string | null }

/** waiting: the plan or the shop on screen is about to change, so it can't be applied yet */
export function ApplyPlan({ plan, summary, role, assumptions, waiting, run, onRun, onChanged, onOpen }: {
  plan: OptimizeResult; summary: Pick<Summary, 'mode' | 'labor_mode'>; role: Role | null; assumptions: Assumptions
  waiting?: boolean; run: Run; onRun: (r: Run) => void; onChanged: () => void; onOpen: (o: ObjectRef) => void
}) {
  const { busy, done, error } = run
  const steps = stepsTo(plan.best, summary)
  const why = plan.best === 'mixed' ? 'No button here sets the shop up to fold part by hand and part by machine.'
    : steps === null ? 'You own a machine, and no action goes back to folding by hand.'
    : steps.map((s) => blockedReason(s.action, role)).find((w) => w !== null) ?? null
  const label = steps?.length === 0 ? 'On best plan' : 'Apply best plan'
  const prices = movedPrices(plan.shocks)
  const at = (m: Method) => `${PLAN[m]} at ${money(plan.costs[m] ?? NaN)}`

  const apply = async () => {
    onRun({ busy: true, done: [], error: null })
    const now: Run = { busy: false, done: [], error: null }
    const shop = sessionId()
    try {
      for (const { action, inputs } of steps ?? []) {
        if (sessionId() !== shop) return // started over since: the new shop hasn't asked for this
        const req = { role, reason: `applied best plan at ${whole(plan.qty_per_day)} a day${prices && ` with ${prices}`}: ${at(plan.best)} vs ${at(plan.runner_up)}`, inputs } as ActionRequest<ActionName>
        now.done.push(await doAction(action, req))
      }
    } catch (e) {
      now.error = problem(e)
    }
    onRun(now)
    onChanged() // after a failure too: the actions before it went through
  }

  return (
    <div className="stack">
      <div className="row">
        <button disabled={busy || waiting || why !== null || steps?.length === 0} onClick={apply}>{busy ? 'Applying…' : label}</button>
        <WhyGrey buttons={[{ label, why }]} />
        <span className="muted">Your shop now: {PLAN[summary.mode === 'buy' ? 'buy' : summary.labor_mode]}.</span>
      </div>
      {error && steps?.length !== 0 && <Problem what="apply the best plan" error={error} />}
      {/* gone once a later decision takes the shop off the plan */}
      {(error || steps?.length === 0) && done.map((r) => <WhatChanged key={r.decision_id} r={r} assumptions={assumptions} onOpen={onOpen} />)}
    </div>
  )
}
