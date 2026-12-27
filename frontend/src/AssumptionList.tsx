// Every number the page uses, with its source, behind a button under the inputs.
import { getPrices } from './api'
import { Source } from './Source'
import type { Assumption, Assumptions, Config } from './types'
import { Loading, More, Problem } from './ui'
import { useLoad } from './useLoad'
import { capital, LABELS, month, NAMES, shown, storePrice } from './words'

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
          {STORE[i][0]}, {month(last.date.slice(0, 7))}: <Source tip={`The ${storePrice(series)}`}>{shown({ value: last.value, unit })}</Source>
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
        Where the numbers come from: Los Angeles for pay, rent, permits, gas, the menu price and the other shops. Ingredient prices and the frozen supplier are national.
        {' '}The survey behind building work and equipment doesn&apos;t say where its shops are. Each is the best source I found.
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
