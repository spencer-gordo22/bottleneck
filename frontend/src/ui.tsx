// Small shared pieces: a number with its source on hover, a bar chart, loading and error text.
import type { ReactNode } from 'react'
import { money } from './format'
import { Source } from './Source'

/** a number on screen; hover shows where it comes from */
export const Num = ({ children, tip }: { children: ReactNode; tip: string }) => (
  <span className="num-tip" title={tip}>
    {children}
  </span>
)

export type Bar = { name: string; value: number; tip: string; tone?: 'make' | 'buy'; best?: boolean; tag?: string; href?: string }

/** one bar a row, as long as its price; line = a price to mark across all of them */
export function Bars({ rows, line }: { rows: Bar[]; line?: { at: number; label: string } }) {
  const longest = Math.max(...rows.map((r) => r.value))
  return (
    <div className={`hbars${line ? ' named' : ''}`}>
      {rows.map((r) => (
        <div key={r.name} className={`hbar ${r.tone ?? ''}${r.best ? ' best' : ''}`}>
          <span className="name">
            {r.href ? <a href={r.href}>{r.name}</a> : r.name}
            {r.tag && <> <span className="tag">{r.tag}</span></>}
          </span>
          <div className="bar" aria-hidden="true">
            <div style={{ width: `${(r.value / longest) * 100}%` }} />
            {line && <i style={{ left: `${(line.at / longest) * 100}%` }} />}
          </div>
          <Source tip={r.tip}>{money(r.value)}</Source>
        </div>
      ))}
      {line && <p className="muted key">{line.label}</p>}
    </div>
  )
}

export const Loading = ({ what }: { what: string }) => <p className="muted">Loading {what}…</p>

export const Problem = ({ what, error }: { what: string; error: string }) => (
  <p className="error" role="alert">
    Couldn't {what}. {error}
  </p>
)
