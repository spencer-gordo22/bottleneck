// Every number the page uses, with its source, behind a button under the inputs.
import { useState } from 'react'
import { getPrices } from './api'
import { Source } from './Source'
import type { Assumptions, Config } from './types'
import { Loading, Problem } from './ui'
import { useLoad } from './useLoad'
import { LABELS, month, showValue } from './words'

const STORE = [['pork price', 'APU0000FD4101'], ['flour price', 'APU0000701111'], ['gas price', 'GASREGW']] as const

/** the latest saved store prices, asked for only once this is on the page */
function StorePrices() {
  const { data, error } = useLoad(() => Promise.all(STORE.map(([, id]) => getPrices(id))), '')
  if (error) return <li><Problem what="load the store prices" error={error} /></li>
  if (!data) return <li><Loading what="the store prices" /></li>
  return data.map(({ series, unit, points }, i) => {
    const last = points.at(-1)
    return last && (
      <li key={series}>
        <span>
          {STORE[i][0]}, {month(last.date.slice(0, 7))}: <Source tip={`The latest saved store price. Source: https://fred.stlouisfed.org/series/${series}`}>{showValue({ value: last.value, unit })}</Source>
        </span>
        <span className="tag kind-sourced">sourced</span>
      </li>
    )
  })
}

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
          <StorePrices />
        </ul>
      )}
    </>
  )
}
