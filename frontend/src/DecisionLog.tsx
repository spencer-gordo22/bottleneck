// The decision log, newest first; the owner answers suggestions.
import { useState, type FormEvent } from 'react'
import { flushSync } from 'react-dom'
import { approveProposal, getDecisions, rejectProposal } from './api'
import { money, whole } from './format'
import type { ActionResult, Decision, RejectResult, Role } from './types'
import { Source } from './Source'
import { random } from './session'
import { blockedReason, notSaved, ROLES, STATUS, what } from './words'

export const when = (at: string) => new Date(`${at.replace(' ', 'T')}Z`).toLocaleString('en-US', { dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' })

/** the message about a decision, to put the focus on */
export const messageId = (id: number) => `saved-${id}`
/** a form that saved something goes away: what says what changed gets its focus, or the keyboard starts over at the top of the page */
export function saved<T extends ActionResult | RejectResult>(r: T, onDone: (r: T) => void) {
  flushSync(() => onDone(r))
  document.getElementById(messageId(r.decision_id))?.focus()
}

/** the shop can turn out to have the answer already, and the buttons or the form go away: the row says which, and gets their focus */
const passFocus = (el: HTMLElement | null) => () => {
  if (el?.contains(document.activeElement)) (el.previousElementSibling as HTMLElement | null)?.focus()
}

type Answering = { role: Role | null; onDone: (r: ActionResult | RejectResult) => void; /** the shop may not be what the page shows */ onRefused: () => void }

function Answer({ d, role, onDone, onRefused }: Answering & { d: Decision }) {
  const [choice, setChoice] = useState<'approve' | 'reject' | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [request_id, setId] = useState('') // one form, one decision, however often it's sent
  const why = blockedReason('approve', role)
  const then = d.expected_json
  const tip = then.status === 'computed' ? `With this change, at ${whole(then.qty_per_day)} a day.` : ''
  const pick = (c: 'approve' | 'reject') => {
    setChoice(c)
    setId(random())
    setError(null) // why approving failed is no reason not to turn it down
    getDecisions().catch(() => {}) // finds out now if your copy is gone, like ActionForm
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    try {
      saved(await (choice === 'approve' ? approveProposal : rejectProposal)(d.id, { role: role!, reason, request_id }), onDone)
    } catch (err) {
      setError(notSaved(err))
      onRefused()
    }
  }
  if (choice === null || why !== null)
    return (
      <>
        <span ref={passFocus} className="row" style={{ flexWrap: 'nowrap' }} title={why ?? undefined}>
          <button disabled={why !== null} onClick={() => pick('approve')}>Approve</button>
          <button disabled={why !== null} onClick={() => pick('reject')}>Turn down</button>
        </span>
        {why !== null && <Source tip={why}>Greyed out?</Source>}
      </>
    )
  return (
    <form ref={passFocus} className="stack" onSubmit={submit}>
      {then.status === 'computed' && (
        <p className="muted">
          If you approve: making costs <Source tip={tip}>{money(then.make_per_dumpling)}</Source> each
          {then.buy_per_dumpling !== null && <>, frozen <Source tip={tip}>{money(then.buy_per_dumpling)}</Source></>}, before any price shocks. Worked out when it was suggested.
        </p>
      )}
      <input autoFocus aria-label="Why?" maxLength={500} placeholder={choice === 'approve' ? 'Why approve?' : 'Why turn it down?'} value={reason} onChange={(e) => setReason(e.target.value)} required />
      {error && <p className="error" role="alert">{error}</p>}
      <span className="row">
        <button type="submit">{choice === 'approve' ? 'Approve' : 'Turn down'}</button>
        <button type="button" onClick={(e) => {
          const cell = e.currentTarget.closest('td')
          flushSync(() => setChoice(null))
          cell?.querySelector('button')?.focus() // Approve is back, and the keyboard goes on from there
        }}>Cancel</button>
      </span>
    </form>
  )
}

/** a long one is cut at a word, and a tap opens the rest: the same fold as a long cell of the writeup's tables (index.css) */
function Reason({ text }: { text: string }) {
  const letters = [...text.trim()] // whole emojis, so none is cut in half
  if (letters.length <= 120) return text
  return <details><summary><span>{letters.slice(0, 120).join('').replace(/\s+\S*$/, '')}…</span></summary>{text}</details>
}

function Row({ d, asked, ...answering }: Answering & { d: Decision; asked: boolean }) {
  return (
    <tr>
      <td className="muted">#{d.id} · {when(d.at)}</td>
      <td>{ROLES[d.role]}</td>
      <td>{what(d)}</td>
      <td><Reason text={d.reason} /></td>
      {asked && (
        <td className="num">
          {d.proposal_status && (
            <div className="stack">
              <span className="muted" tabIndex={-1}>{STATUS[d.proposal_status]}</span>
              {d.proposal_status === 'proposed' && <Answer d={d} {...answering} />}
            </div>
          )}
        </td>
      )}
    </tr>
  )
}

export function DecisionLog({ log, ...answering }: Answering & { log: Decision[] }) {
  if (!log.length) return <p className="muted">No decisions yet. Each one is saved here, with its reason.</p>
  const asked = log.some((d) => d.proposal_status) // without a suggestion there is nothing to answer
  return (
    <table className="log">
      <thead>
        <tr>
          <th>When</th>
          <th>Who</th>
          <th>What</th>
          <th>Why</th>
          {asked && <th className="num">Owner's answer</th>}
        </tr>
      </thead>
      <tbody>
        {log.map((d) => (
          <Row key={d.id} d={d} asked={asked} {...answering} />
        ))}
      </tbody>
    </table>
  )
}
