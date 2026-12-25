// Every number the page uses, with its source, behind a button under the inputs.
import { useState } from 'react'
import { Source } from './Source'
import type { Assumptions, Config } from './types'
import { LABELS, showValue } from './words'

/** now = the settings a decision or a box at the top changed, by name */
export function AssumptionList({ assumptions, now, from }: { assumptions: Assumptions; now: Config; from: (key: string) => string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button className="group" aria-expanded={open} aria-controls={open ? 'assumptions' : undefined} onClick={() => setOpen(!open)}>
        Assumptions
      </button>
      {open && (
        <ul id="assumptions" className="assumptions">
          {Object.entries(assumptions).map(([k, a]) => {
            const value = now[k] ?? a.value
            const sourced = a.kind === 'sourced' && value === a.value // a number you changed is your choice, whatever the old one was
            return (
              <li key={k}>
                <span>
                  {LABELS[k] ?? k}: <Source tip={from(k)}>{showValue({ value, unit: a.unit })}</Source>
                </span>
                <span className={`tag kind-${sourced ? 'sourced' : 'assumed'}`}>{sourced ? 'sourced' : 'my choice'}</span>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
