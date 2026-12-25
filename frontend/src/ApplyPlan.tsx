// One button that takes your shop to the best plan with the same actions as the decision buttons, each checked and logged.
import { useState } from 'react'
import { doAction } from './api'
import { WhatChanged, WhyGrey } from './Decisions'
import { money } from './format'
import { stepsTo } from './plan'
import { sessionId } from './session'
import type { ActionName, ActionRequest, ActionResult, Assumptions, Method, ObjectRef, OptimizeResult, Role, Summary } from './types'
import { Problem } from './ui'
import { blockedReason, PLAN, problem } from './words'

/** waiting: the plan or the shop on screen is about to change, so it can't be applied yet */
export function ApplyPlan({ plan, summary, role, assumptions, waiting, onChanged, onOpen }: {
  plan: OptimizeResult; summary: Pick<Summary, 'mode' | 'labor_mode'>; role: Role | null; assumptions: Assumptions
  waiting?: boolean; onChanged: () => void; onOpen: (o: ObjectRef) => void
}) {
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<ActionResult[]>([])
  const [error, setError] = useState<string | null>(null)
  const steps = stepsTo(plan.best, summary)
  const why = steps === null ? 'You own a machine, and no action goes back to folding by hand.'
    : steps.map((s) => blockedReason(s.action, role)).find((w) => w !== null) ?? null
  const label = steps?.length === 0 ? 'On best plan' : 'Apply best plan'
  const at = (m: Method) => `${PLAN[m]} at ${money(plan.costs[m] ?? NaN)}`

  const apply = async () => {
    setBusy(true)
    setError(null)
    setDone([])
    const shop = sessionId()
    try {
      for (const { action, inputs } of steps ?? []) {
        if (sessionId() !== shop) return // started over since: the new shop hasn't asked for this
        const req = { role, reason: `applied best plan: ${at(plan.best)} vs ${at(plan.runner_up)}`, inputs } as ActionRequest<ActionName>
        const r = await doAction(action, req)
        setDone((before) => [...before, r])
      }
    } catch (e) {
      setError(problem(e))
    }
    setBusy(false)
    onChanged() // after a failure too: the actions before it went through
  }

  return (
    <div className="stack">
      <div className="row">
        <button disabled={busy || waiting || why !== null || steps?.length === 0} onClick={apply}>{busy ? 'Applying…' : label}</button>
        <WhyGrey buttons={[{ label, why }]} />
      </div>
      {error && <Problem what="apply the best plan" error={error} />}
      {/* gone once a later decision takes the shop off the plan */}
      {(error || steps?.length === 0) && done.map((r) => <WhatChanged key={r.decision_id} r={r} assumptions={assumptions} onOpen={onOpen} />)}
    </div>
  )
}
