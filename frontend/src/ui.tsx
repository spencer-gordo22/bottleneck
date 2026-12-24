// Small shared pieces: a number with its source on hover, a bar chart, loading and error text.
import type { ReactNode } from 'react'
import { money } from './words'

/** a number on screen; hover shows where it comes from */
export const Num = ({ children, tip }: { children: ReactNode; tip: string }) => (
  <span className="num-tip" title={tip}>
    {children}
  </span>
)

export type Bar = { name: string; value: number; tip: string; tone?: 'make' | 'buy'; best?: boolean }

/** one bar a row, as long as its price */
export function Bars({ rows }: { rows: Bar[] }) {
  const longest = Math.max(...rows.map((r) => r.value))
  return (
    <div className="hbars">
      {rows.map((r) => (
        <div key={r.name} className={`hbar ${r.tone ?? ''}${r.best ? ' best' : ''}`} title={r.tip}>
          <span>{r.name}</span>
          <div className="bar" aria-hidden="true">
            <div style={{ width: `${(r.value / longest) * 100}%` }} />
          </div>
          <span>{money(r.value)}</span>
        </div>
      ))}
    </div>
  )
}

export const Loading = ({ what }: { what: string }) => <p className="muted">Loading {what}…</p>

export const Problem = ({ what, error }: { what: string; error: string }) => (
  <p className="error" role="alert">
    Couldn't {what}. {error}
  </p>
)
