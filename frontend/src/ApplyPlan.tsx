// What your shop does today and the cheapest plan, with one button that switches to it: with the same action as the decision buttons, checked and logged.
import { doAction } from './api'
import { WhatChanged } from './Decisions'
import { money, whole } from './format'
import { stepTo, type Step } from './plan'
import type { ActionName, ActionRequest, ActionResult, Assumptions, Method, ObjectRef, OptimizeResult, Role, Summary } from './types'
import { Problem } from './ui'
import { blockedReason, movedPrices, PLAN, problem } from './words'

const TODAY = { buy: 'buys frozen', hand: 'folds by hand', machine: 'folds by machine' }
const WAY: Record<Method, string> = { buy: 'frozen', hand: 'hand', machine: 'machine', mixed: 'mixed' }

/** one press of the button: still going, what it changed, what went wrong */
export type Run = { busy: boolean; done: ActionResult | null; error: string | null }

/** waiting: the plan or the shop on screen is about to change, so it can't be applied yet */
export function ApplyPlan({ plan, summary, role, assumptions, waiting, run, onRun, onChanged, onOpen }: {
  plan: OptimizeResult; summary: Pick<Summary, 'mode' | 'labor_mode'>; role: Role | null; assumptions: Assumptions
  waiting?: boolean; run: Run; onRun: (r: Run) => void; onChanged: () => void; onOpen: (o: ObjectRef) => void
}) {
  const { busy, done, error } = run
  const step = stepTo(plan.best, summary)
  const there = step === 'there'
  const unused = plan.best === 'machine' && summary.labor_mode === 'machine' && summary.mode === 'buy' // the machine is bought, and folds nothing
  const allowed = step === null || there || blockedReason(step.action, role) === null
  const prices = movedPrices(plan.shocks)
  const at = (m: Method) => `${PLAN[m]} at ${money(plan.costs[m] ?? NaN)}`

  const apply = async () => {
    onRun({ busy: true, done: null, error: null })
    const { action, inputs } = step as Step // the button is only there with one
    try {
      const req = { role, reason: `applied cheapest plan at ${whole(plan.qty_per_day)} a day${prices && ` with ${prices}`}: ${at(plan.best)} vs ${at(plan.runner_up)}`, inputs } as ActionRequest<ActionName>
      onRun({ busy: false, done: await doAction(action, req), error: null })
    } catch (e) {
      onRun({ busy: false, done: null, error: problem(e) })
    }
    onChanged() // after a failure too: the shop may not be what the page shows
  }

  return (
    <div className="stack">
      <div className="row">
        <span tabIndex={-1}>
          {unused ? 'You own a machine but still buy frozen. Switch to making to use it.'
            : `Your shop today: ${TODAY[summary.mode === 'buy' ? 'buy' : summary.labor_mode]}. ${there ? "That's the cheapest plan." : `Cheapest plan: ${WAY[plan.best]}.`}`}
          {step === null && (plan.best === 'mixed' ? ' No button here sets up a mix.' : " You own a machine, so you can't switch back to hand.")}
        </span>
        {/* a press that's still going shows, even when the plan has changed since. the button goes away after, so the focus moves to the line that says what the shop does now */}
        {(busy || (step !== null && !there)) && <button disabled={busy || waiting || !allowed} onClick={(e) => { (e.currentTarget.previousElementSibling as HTMLElement).focus(); void apply() }}>{busy ? 'Switching…' : `Switch to ${unused ? 'making' : WAY[plan.best]}`}</button>}
        {!busy && !allowed && <span className="muted">Only the owner can switch</span>}
      </div>
      {error && !there && <Problem what="switch" error={error} />}
      {/* gone once a later decision takes the shop off the plan */}
      {there && done && <WhatChanged r={done} assumptions={assumptions} onOpen={onOpen} />}
    </div>
  )
}
