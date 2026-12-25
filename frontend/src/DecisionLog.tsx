// The decision log, newest first: check any decision against today's prices; the owner answers suggestions.
import { useState, type FormEvent } from 'react'
import { approveProposal, getDecisions, rejectProposal, reviewDecision } from './api'
import { change, money, whole } from './format'
import type { ActionResult, Decision, RejectResult, Review, Role } from './types'
import { Source } from './Source'
import { Problem } from './ui'
import { blockedReason, problem, ROLES, SIDE, STATUS, what } from './words'

const when = (at: string) => new Date(`${at.replace(' ', 'T')}Z`).toLocaleString('en-US', { dateStyle: 'short', timeStyle: 'short', hourCycle: 'h23' })

function ReviewPanel({ r }: { r: Review }) {
  const verdict = r.cheaper_now === null || r.cheaper_then === null
    ? "Can't tell yet: one of the costs couldn't be worked out."
    : r.flipped
      ? `No. Back then, ${SIDE[r.cheaper_then]} was cheaper; with today's prices, ${SIDE[r.cheaper_now]} is.`
      : `Yes. ${SIDE[r.cheaper_now][0].toUpperCase()}${SIDE[r.cheaper_now].slice(1)} was cheaper then and still is today.`
  // the costs too: a saved latest price can be the same while older ones the model reads are not
  const same = r.make.expected === r.make.actual && r.buy.expected === r.buy.actual
    && Object.keys({ ...r.prices_then, ...r.prices_now }).every((s) => r.prices_then[s]?.value === r.prices_now[s]?.value)
  return (
    <div className="stack">
      <table>
        <thead>
          <tr>
            <th>At {whole(r.qty_per_day)} dumplings a day</th>
            <th className="num">Expected then</th>
            <th className="num">With today&apos;s prices</th>
            {!same && <th className="num">Change</th>}
          </tr>
        </thead>
        <tbody>
          {([['make', 'Making your own', r.make], ['buy', 'Buying from the supplier', r.buy]] as const).map(([tone, label, s]) => (
            <tr key={tone}>
              <td className={tone}>{label}</td>
              <td className="num">{s.expected === null ? '—' : `${money(s.expected)} a dumpling`}</td>
              <td className="num">{s.actual === null ? '—' : `${money(s.actual)} a dumpling`}</td>
              {!same && <td className="num">{s.expected === null || s.actual === null ? '—' : change(s.expected, s.actual)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      {same && <p>Same prices as when decided, no change.</p>}
      <p>
        <strong>Same answer as then? </strong>
        {verdict}
      </p>
    </div>
  )
}

function Answer({ d, role, onDone }: { d: Decision; role: Role | null; onDone: (r: ActionResult | RejectResult) => void }) {
  const [choice, setChoice] = useState<'approve' | 'reject' | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const why = blockedReason('approve', role)
  const pick = (c: 'approve' | 'reject') => {
    setChoice(c)
    getDecisions().catch(() => {}) // finds out now if your copy is gone, like ActionForm
  }
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    try {
      onDone(await (choice === 'approve' ? approveProposal : rejectProposal)(d.id, { role: role!, reason }))
    } catch (err) {
      setError(problem(err))
    }
  }
  if (choice === null || why !== null)
    return (
      <>
        <span className="row" style={{ flexWrap: 'nowrap' }} title={why ?? undefined}>
          <button disabled={why !== null} onClick={() => pick('approve')}>Approve</button>
          <button disabled={why !== null} onClick={() => pick('reject')}>Turn down</button>
        </span>
        {why !== null && <Source tip={why}>Greyed out?</Source>}
      </>
    )
  return (
    <form className="stack" onSubmit={submit}>
      <input autoFocus aria-label="Why?" maxLength={500} placeholder={`Why ${choice === 'approve' ? 'approve' : 'turn it down'}? Up to 500 characters`} value={reason} onChange={(e) => setReason(e.target.value)} required />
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
        <td><Source label={`Why? Decision #${d.id}`} tip={d.reason}>why?</Source></td>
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
  if (!log.length) return <p className="muted">No decisions yet. Each one is saved here with why it was made.</p>
  return (
    <table className="log">
      <thead>
        <tr>
          <th>When</th>
          <th>Who</th>
          <th>What</th>
          <th aria-label="Why" />
          <th aria-label="Check" />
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
