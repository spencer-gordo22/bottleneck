// Small shared pieces: a number with its source on hover, loading and error text.
import type { ReactNode } from 'react'

/** a number on screen; hover shows where it comes from */
export const Num = ({ children, tip }: { children: ReactNode; tip: string }) => (
  <span className="num-tip" title={tip}>
    {children}
  </span>
)

export const Loading = ({ what }: { what: string }) => <p className="muted">Loading {what}…</p>

export const Problem = ({ what, error }: { what: string; error: string }) => (
  <p className="error" role="alert">
    Couldn't {what}. {error}
  </p>
)
