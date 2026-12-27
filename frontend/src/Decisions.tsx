// Decisions: action buttons (greyed out by role), a form that asks for the details and a reason, and the log.
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import { doAction, getDecisions } from './api'
import { DecisionLog, messageId, saved } from './DecisionLog'
import { cash, whole } from './format'
import { build, RECIPE, type Fields } from './inputs'
import type { ShockPercents } from './shocks'
import type { ActionName, ActionRequest, ActionResult, Assumptions, Choice, Config, Decision, Ingredient, ObjectRef, RejectResult, Role } from './types'
import { Section } from './Section'
import { random } from './session'
import { Source } from './Source'
import { ACTIONS, already, blockedReason, capital, INGREDIENTS, movedPrices, NAMES, notSaved, oldToNew, RESPONSES, sourceOf, type Now } from './words'

/** an action picked from a button; the panel can also say which ingredient */
export type Pick = { action: ActionName; to?: Choice; ingredient?: Ingredient }

const BUTTONS: (Pick & { label: string; tone?: Choice })[] = [
  { action: 'switch_mode', to: 'make', label: 'Switch to making', tone: 'make' },
  { action: 'switch_mode', to: 'buy', label: 'Switch to buying', tone: 'buy' },
  { action: 'buy_machine', label: ACTIONS.buy_machine },
  { action: 'respond_to_shock', label: ACTIONS.respond_to_shock },
  { action: 'change_recipe', label: ACTIONS.change_recipe },
  { action: 'change_rule', label: ACTIONS.change_rule },
  { action: 'order_supplies', label: ACTIONS.order_supplies },
  { action: 'propose_change', label: ACTIONS.propose_change },
]

/** why buttons are greyed out, for anyone who can't hover; nothing when none are */
export function WhyGrey({ buttons }: { buttons: { label: string; why: string | null }[] }) {
  const grey = buttons.filter((b) => b.why !== null)
  return grey.length > 0 && <Source tip={grey.map((b) => `${b.label}: ${b.why}`).join('\n')}>Greyed out?</Source>
}

/** one button per action; greyed out when this role can't do it */
export function ActionButtons({ role, now, onPick }: { role: Role | null; now: Now; onPick: (p: Pick) => void }) {
  const whyNot = (b: Pick) => blockedReason(b.action, role) ?? already(b.action, b.to, now)
  return (
    <div className="row">
      {BUTTONS.map((b) => {
        const why = whyNot(b)
        return (
          // the tooltip sits on a wrapper: disabled buttons don't get hover events in every browser
          <span key={b.label} title={why ?? undefined}>
            <button className={b.tone} disabled={why !== null} onClick={() => onPick(b)}>
              {b.label}
            </button>
          </span>
        )
      })}
      {role !== null && <WhyGrey buttons={BUTTONS.map((b) => ({ label: b.label, why: whyNot(b) }))} />}
    </div>
  )
}

const num = (label: string, key: string, f: Fields, set: (k: string, v: string) => void, unit: string, step = 'any', most?: number) => (
  <label key={key} className="field">
    <span>
      {label} <span className="muted">({unit})</span>
    </span>
    <input type="number" min={0} max={most} step={step} value={f[key]} onChange={(e) => set(key, e.target.value)} required />
  </label>
)

function Inputs({ action, f, set, shocks, makes, assumptions }: {
  action: ActionName; f: Fields; set: (k: string, v: string) => void; shocks: ShockPercents; /** its own already */ makes: boolean; assumptions: Assumptions
}) {
  const recipe = <div className="grid-2">{RECIPE.map((k) => num(capital(NAMES[k]), k, f, set, 'g'))}</div>
  const to = (
    <label className="field">
      <span>Switch to</span>
      <select value={f.to} onChange={(e) => set('to', e.target.value)}>
        <option value="make">Making your own</option>
        <option value="buy">Buying frozen</option>
      </select>
    </label>
  )
  switch (action) {
    case 'buy_machine':
      return (
        <>
          <p>
            A machine costs <Source tip={sourceOf('machine_price', assumptions.machine_price)}>{cash(Number(assumptions.machine_price?.value ?? 0))}</Source> and
            folds <Source tip={sourceOf('machine_rate_per_hr', assumptions.machine_rate_per_hr)}>{whole(Number(assumptions.machine_rate_per_hr?.value ?? 0))} dumplings per hour</Source>.
          </p>
          {!makes && (
            <label className="row" style={{ flexWrap: 'nowrap', minHeight: 40 }}>
              <input type="checkbox" style={{ width: 18, minHeight: 18, margin: 0, flex: 'none' }} checked={f.also_make !== ''} onChange={(e) => set('also_make', e.target.checked ? 'yes' : '')} />
              Also switch to making your own, so the machine gets used.
            </label>
          )}
        </>
      )
    case 'switch_mode':
      return to
    case 'change_recipe':
      return recipe
    case 'change_rule':
      return num(capital(NAMES.min_pork_share), 'min_pork_pct', f, set, '% of all the filling, by weight', 'any', 100)
    case 'order_supplies':
      return (
        <div className="grid-2">
          <label className="field">
            <span>What</span>
            <select value={f.ingredient} onChange={(e) => set('ingredient', e.target.value)}>
              {(['pork', 'flour', 'cabbage'] as const).map((i) => (
                <option key={i} value={i}>
                  {INGREDIENTS[i]}
                </option>
              ))}
            </select>
          </label>
          {num('How much', 'lbs', f, set, 'lb')}
        </div>
      )
    case 'respond_to_shock': {
      return (
        <div className="stack">
          <p>
            Price change: {movedPrices(shocks) || 'none yet. Change a price at the top.'}
          </p>
          <label className="field">
            <span>What will you do?</span>
            <select value={f.response} onChange={(e) => set('response', e.target.value)}>
              {Object.entries(RESPONSES).map(([k, label]) => (
                <option key={k} value={k}>
                  {label[0].toUpperCase() + label.slice(1)}
                </option>
              ))}
            </select>
          </label>
          {f.response === 'raise_menu_price' && num('New menu price', 'menu_price', f, set, '$ each', '0.01')}
          {f.response === 'change_recipe' && recipe}
          {f.response === 'switch_mode' && to}
        </div>
      )
    }
    case 'propose_change':
      return (
        <div className="stack">
          <label className="field">
            <span>What do you suggest?</span>
            <select value={f.target} onChange={(e) => set('target', e.target.value)}>
              {BUTTONS.filter((b) => b.action !== 'propose_change' && b.to !== 'buy').map((b) => (
                <option key={b.action} value={b.action}>
                  {ACTIONS[b.action]}
                </option>
              ))}
            </select>
          </label>
          <Inputs action={f.target as ActionName} f={f} set={set} shocks={shocks} makes={makes} assumptions={assumptions} />
        </div>
      )
  }
}

const OUTCOME = {
  applied: 'Done. What changed:',
  proposed: 'Sent to the owner. Nothing changes until they approve.',
  rejected: 'Turned down. Nothing changed.',
}

/** after a decision: each object it changed, old -> new, and the decision itself. every chip opens that object */
export function WhatChanged({ r, assumptions, onOpen }: {
  r: ActionResult | RejectResult; assumptions: Assumptions; onOpen: (o: ObjectRef) => void
}) {
  const name = `Decision #${r.decision_id}`
  /** what changed, without the object's name again: "Pork on hand", not "Pork pork on hand" */
  const moved = (o: ActionResult['changed'][number]) => {
    const all = oldToNew(o, assumptions)
    return all.startsWith(`${o.name.toLowerCase()} `) ? all.slice(o.name.length + 1) : all
  }
  return (
    <div role="status" className="stack" id={messageId(r.decision_id)} tabIndex={-1}>
      <p>{r.status === 'applied' && r.changed.length === 0 ? 'Done. Nothing changed.' : OUTCOME[r.status]}</p>
      <div className="row">
        {r.changed.map((o) => (
          <button key={`${o.type}/${o.id}`} className="chip" onClick={() => onOpen(o)}>
            <strong>{o.name}</strong> {moved(o)}
          </button>
        ))}
        <button className="chip" onClick={() => onOpen({ type: 'decision', id: String(r.decision_id), name })}>
          saved as <strong>{name}</strong>
        </button>
      </div>
    </div>
  )
}

export function ActionForm({ pick, role, shocks, config, assumptions, onDone, onRefused, onCancel }: {
  pick: Pick; role: Role; shocks: ShockPercents; config: Config; assumptions: Assumptions
  onDone: (r: ActionResult) => void; /** the shop may not be what the page shows */ onRefused: () => void; onCancel: () => void
}) {
  const now = (k: string) => String(config[k] ?? assumptions[k]?.value ?? '')
  const grams = (k: string) => now(k) && String(Math.round(Number(now(k)) * 10) / 10)
  const least = now('min_pork_share') && String(Number((Number(now('min_pork_share')) * 100).toFixed(6))) // so 57% isn't 56.99999999999999
  const makes = config.mode === 'make'
  const [start] = useState<Fields>({
    to: pick.to ?? (makes ? 'buy' : 'make'), also_make: 'yes', ingredient: pick.ingredient ?? 'pork', lbs: '', response: 'absorb', menu_price: now('menu_price_per_dumpling'), min_pork_pct: least,
    target: config.labor_mode === 'machine' ? 'switch_mode' : 'buy_machine', reason: '', ...Object.fromEntries(RECIPE.map((k) => [k, grams(k)])),
  })
  const [f, setF] = useState(start)
  const [request_id] = useState(random) // one form, one decision, however often it's sent
  const made = useRef<boolean>(undefined) // makes at the first try: once that got saved the shop can make its own, and trying again still has to ask the same
  const [opener] = useState(() => globalThis.document?.activeElement as HTMLElement | null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const set = (k: string, v: string) => setF((old) => ({ ...old, [k]: v }))
  // any call finds out if the server still has your copy: ask before the form is filled in. saving reports other problems
  useEffect(() => void getDecisions().catch(() => {}), [])

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return // not a disabled button: that would lose the focus
    setBusy(true)
    setError(null)
    try {
      // makes can change while the form is open: no box on screen, nothing extra sent
      const req = { role, reason: f.reason, request_id, inputs: build(pick.action, (made.current ??= makes) ? { ...f, also_make: '' } : f, shocks, start) } as ActionRequest<ActionName>
      saved(await doAction(pick.action, req), onDone)
    } catch (err) {
      setError(notSaved(err))
      onRefused()
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="card stack" onSubmit={submit} aria-label={ACTIONS[pick.action]}>
      <h3>{pick.action === 'switch_mode' ? `Switch to ${f.to === 'make' ? 'making' : 'buying'}` : ACTIONS[pick.action]}</h3>
      <Inputs action={pick.action} f={f} set={set} shocks={shocks} makes={makes} assumptions={assumptions} />
      <label className="field">
        <span>
          Why? <span className="muted">(500 characters at most)</span>
        </span>
        <textarea rows={2} maxLength={500} value={f.reason} onChange={(e) => set('reason', e.target.value)} required placeholder="e.g. pork went up again this month" />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row">
        <button type="submit">
          {busy ? 'Saving…' : pick.action === 'propose_change' ? 'Send to owner' : 'Save decision'}
        </button>
        <button type="button" onClick={() => (flushSync(onCancel), opener?.focus())}>
          Cancel
        </button>
      </div>
    </form>
  )
}

export function Decisions(props: {
  role: Role | null; shocks: ShockPercents; config: Config; assumptions: Assumptions; log: Decision[]; onChanged: () => void
  onOpen: (o: ObjectRef) => void; now: Now
}) {
  const { role, log, onChanged } = props
  const [pick, setPick] = useState<Pick | null>(null)
  const [done, setDone] = useState<ActionResult | RejectResult | null>(null)
  return (
    <Section id="decisions" title="Decisions">
      {role === null && <p className="muted"><Source tip="Pick your role at the top to make a decision. Each role can do different things.">Pick a role</Source></p>}
      <ActionButtons role={role} now={props.now} onPick={(p) => (setPick(p), setDone(null))} />
      {done && <WhatChanged r={done} assumptions={props.assumptions} onOpen={props.onOpen} />}
      {pick && role && blockedReason(pick.action, role) === null && (
        <ActionForm
          key={`${pick.action}-${pick.to}-${role}`}
          pick={pick}
          role={role}
          shocks={props.shocks}
          config={props.config}
          assumptions={props.assumptions}
          onRefused={onChanged}
          onCancel={() => setPick(null)}
          onDone={(r) => (setPick(null), setDone(r), onChanged())}
        />
      )}
      <div className="log-box">
        <DecisionLog log={log} role={role} onRefused={onChanged} onDone={(r) => (setDone(r), onChanged())} />
      </div>
    </Section>
  )
}
