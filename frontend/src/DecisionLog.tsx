// The decision log, newest first: check any decision against today's prices; the owner answers suggestions.
import { useState, type FormEvent } from 'react'
import { approveProposal, rejectProposal, reviewDecision } from './api'
import { change, money, whole } from './format'
import type { ActionResult, Decision, RejectResult, Review, Role } from './types'
import { Source } from './Source'
import { Problem } from './ui'
import { problem, ROLES, SIDE, STATUS, what } from './words'

const when = (at: string) => new Date(`${at.replace(' ', 'T')}Z`).toLocaleString('en-US', { dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' })

/** the first three words of a reason; the rest opens on tap */
const short = (reason: string) => {
  const words = reason.split(/\s+/)
  return words.length > 3 ? `${words.slice(0, 3).join(' ')}…` : reason
}

function ReviewPanel({ r }: { r: Review }) {
  const verdict = r.cheaper_now === null || r.cheaper_then === null
    ? "Can't tell yet: one of the costs couldn't be worked out."
    : r.flipped
      ? `Probably not anymore. Back then, ${SIDE[r.cheaper_then]} was cheaper; with today's prices, ${SIDE[r.cheaper_now]} is.`
      : `Yes. ${SIDE[r.cheaper_now][0].toUpperCase()}${SIDE[r.cheaper_now].slice(1)} was cheaper then and still is today.`
  return (
    <div className="stack">
      <table>
        <thead>
          <tr>
            <th>At {whole(r.qty_per_day)} dumplings a day</th>
            <th className="num">Expected then</th>
            <th className="num">With today&apos;s prices</th>
            <th className="num">Change</th>
          </tr>
        </thead>
        <tbody>
          {([['make', 'Making your own', r.make], ['buy', 'Buying from the supplier', r.buy]] as const).map(([tone, label, s]) => (
            <tr key={tone}>
              <td className={tone}>{label}</td>
              <td className="num">{s.expected === null ? '—' : `${money(s.expected)} a dumpling`}</td>
              <td className="num">{s.actual === null ? '—' : `${money(s.actual)} a dumpling`}</td>
              <td className="num">{s.expected === null || s.actual === null ? '—' : change(s.expected, s.actual)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        <strong>Still the right call? </strong>
        {verdict}
      </p>
    </div>
  )
}

function Answer({ d, role, onDone }: { d: Decision; role: Role | null; onDone: (r: ActionResult | RejectResult) => void }) {
  const [choice, setChoice] = useState<'approve' | 'reject' | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const owner = role === 'owner'
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    try {
      onDone(await (choice === 'approve' ? approveProposal : rejectProposal)(d.id, { role: 'owner', reason }))
    } catch (err) {
      setError(problem(err))
    }
  }
  if (choice === null)
    return (
      <span className="row" style={{ flexWrap: 'nowrap' }} title={owner ? undefined : 'Only the owner can answer suggestions.'}>
        <button disabled={!owner} onClick={() => setChoice('approve')}>Approve</button>
        <button disabled={!owner} onClick={() => setChoice('reject')}>Turn down</button>
      </span>
    )
  return (
    <form className="stack" onSubmit={submit}>
      <input aria-label="Why?" placeholder={`Why ${choice === 'approve' ? 'approve' : 'turn it down'}?`} value={reason} onChange={(e) => setReason(e.target.value)} required />
      {error && <Problem what="save that" error={error} />}
      <span className="row">
        <button type="submit" disabled={!reason.trim()}>{choice === 'approve' ? 'Approve' : 'Turn down'}</button>
        <button type="button" onClick={() => setChoice(null)}>Cancel</button>
      </span>
    </form>
  )
}

function Row({ d, role, onDone }: { d: Decision; role: Role | null; onDone: (r: ActionResult | RejectResult) => void }) {
  const [review, setReview] = useState<{ loading: boolean; data?: Review; error?: string } | null>(null)
  const check = () => {
    setReview({ loading: true })
    reviewDecision(d.id).then((data) => setReview({ loading: false, data }), (e: unknown) => setReview({ loading: false, error: problem(e) }))
  }
  return (
    <>
      <tr>
        <td className="muted">#{d.id} · {when(d.at)}</td>
        <td>{ROLES[d.role]}</td>
        <td>
          {what(d)}
          {d.proposal_status && <span className="muted"> · {STATUS[d.proposal_status]}</span>}
        </td>
        <td>{short(d.reason) === d.reason ? d.reason : <Source tip={d.reason}>{short(d.reason)}</Source>}</td>
        <td className="num">
          <div className="stack">
            <button onClick={check} disabled={review?.loading} aria-label={`Check decision #${d.id} against today's prices`}>
              {review?.loading ? 'Checking…' : 'Check'}
            </button>
            {d.proposal_status === 'proposed' && <Answer d={d} role={role} onDone={onDone} />}
          </div>
        </td>
      </tr>
      {review && !review.loading && (
        <tr className="review">
          <td colSpan={5}>
            {review.error ? <Problem what="check this decision" error={review.error} /> : review.data && <ReviewPanel r={review.data} />}
          </td>
        </tr>
      )}
    </>
  )
}

export function DecisionLog({ log, role, onDone }: { log: Decision[]; role: Role | null; onDone: (r: ActionResult | RejectResult) => void }) {
  if (!log.length) return <p className="muted">No decisions yet. Every decision is saved here for good, with why it was made.</p>
  return (
    <table className="log">
      <thead>
        <tr>
          <th>When</th>
          <th>Who</th>
          <th>What</th>
          <th>Why</th>
          <th />
        </tr>
      </thead>
      <tbody>
        {log.map((d) => (
          <Row key={d.id} d={d} role={role} onDone={onDone} />
        ))}
      </tbody>
    </table>
  )
}
