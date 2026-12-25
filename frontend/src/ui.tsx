// Small shared pieces: a bar chart, a button that opens more, loading and error text.
import { useState, type ReactNode } from 'react'
import { money } from './format'
import { Source } from './Source'

export type Bar = { name: string; value: number; tip: string; tone?: 'make' | 'buy'; best?: boolean; tag?: string; href?: string; /** next to the name */ note?: string }

/** one bar a row, as long as its price; line = a price to mark across all of them */
export function Bars({ rows, line, show = money }: { rows: Bar[]; line?: { at: number; label: string }; show?: (n: number) => string }) {
  const longest = Math.max(...rows.map((r) => r.value))
  return (
    <div className={`hbars${rows.some((r) => r.tag) ? ' named' : ''}`}>
      {rows.map((r) => (
        <div key={r.name} className={`hbar ${r.tone ?? ''}${r.best ? ' best' : ''}`}>
          <span className="name">
            {r.href ? <a href={r.href}>{r.name}</a> : r.name}
            {r.note && ` (${r.note})`}
            {r.tag && <> <span className="tag">{r.tag}</span></>}
          </span>
          <div className="bar" aria-hidden="true">
            <div style={{ width: `${(r.value / longest) * 100}%` }} />
            {line && <i style={{ left: `${(line.at / longest) * 100}%` }} />}
          </div>
          <Source tip={r.tip}>{show(r.value)}</Source>
        </div>
      ))}
      {line && <p className="muted key">{line.label}</p>}
    </div>
  )
}

/** something extra in a section, behind a button: closed at first, and loaded only once you open it */
export function More({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="group" aria-expanded={open} onClick={() => setOpen(!open)}>
        {title}
      </button>
      {open && children}
    </>
  )
}

export const Loading = ({ what }: { what: string }) => <p className="muted">Loading {what}…</p>

export const Problem = ({ what, error }: { what: string; error: string }) => (
  <p className="error" role="alert">
    Couldn't {what}. {error}
  </p>
)
