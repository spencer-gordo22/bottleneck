// Every number the page uses, with its source, behind a button under the inputs.
import { getPrices } from './api'
import { Source } from './Source'
import type { Assumption, Assumptions, Config } from './types'
import { Loading, More, Problem } from './ui'
import { useLoad } from './useLoad'
import { capital, LABELS, month, NAMES, shown } from './words'

const STORE = [['Pork price', 'APU0000FD4101'], ['Flour price', 'APU0000701111'], ['Fuel price', 'APUS49A74714']] as const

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
          {STORE[i][0]}, {month(last.date.slice(0, 7))}: <Source tip={`The latest saved store price. Source: https://fred.stlouisfed.org/series/${series}`}>{shown({ value: last.value, unit })}</Source>
        </span>
        <span className="tag kind-sourced">sourced</span>
      </li>
    )
  })
}

/** where a number stands. one you changed is your choice, whatever the old one was */
export function Kind({ a, value }: { a: Assumption | undefined; value: unknown }) {
  const sourced = a?.kind === 'sourced' && value === a.value
  return <span className={`tag kind-${sourced ? 'sourced' : 'assumed'}`}>{sourced ? 'sourced' : 'my choice'}</span>
}

/** now = the settings a decision or a box at the top changed, by name */
export function AssumptionList({ assumptions, now, from }: { assumptions: Assumptions; now: Config; from: (key: string) => string }) {
  return (
    <More title="Assumptions">
      <p className="muted">
        Where the numbers come from: Wages are national, the menu price is from Denver, other shops are in San Francisco and Santa Monica, lease and permits are LA County.
        {' '}Each is the best source I found; it isn&apos;t one real city.
      </p>
      <ul className="assumptions">
        {Object.entries(assumptions).map(([k, a]) => {
          const value = now[k] ?? a.value
          return (
            <li key={k}>
              <span>
                {/* the short name; its source opens with the name spelled out */}
                {capital(NAMES[k] ?? k)}: <Source tip={from(k).replace(capital(NAMES[k] ?? k), capital(LABELS[k] ?? k))}>{shown({ value, unit: a.unit })}</Source>
              </span>
              <Kind a={a} value={value} />
            </li>
          )
        })}
        <StorePrices />
      </ul>
    </More>
  )
}
