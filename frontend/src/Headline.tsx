// Top of the page: the one-sentence answer, then make vs buy per dumpling today.
import type { Assumptions, Summary } from './types'
import { Num } from './ui'
import { BUY_FROM, headline, MAKE_FROM, money, SIDE, sourceOf, whole, workedOut } from './words'

function Cost({ tone, title, value, from }: { tone: 'make' | 'buy'; title: string; value: number | null; from: string[] }) {
  return (
    <div className="card stack">
      <span className={`label ${tone}`}>{title}</span>
      <p className={`big ${tone}`}>
        {value === null ? 'Not worked out yet' : <Num tip={workedOut(from)}>{money(value)} a dumpling</Num>}
      </p>
    </div>
  )
}

export function Headline({ summary, qty, assumptions }: { summary: Summary; qty: number | null; assumptions: Assumptions }) {
  const doing = summary.mode === null ? "You haven't picked making or buying yet." : `Right now you're ${SIDE[summary.mode]}.`
  return (
    <section className="stack">
      <span className="label">The short answer</span>
      <h1>{headline(summary, qty)}</h1>
      <div className="grid-2">
        <Cost tone="make" title="Making your own costs" value={summary.make_per_dumpling} from={MAKE_FROM} />
        <Cost tone="buy" title="Buying from the supplier costs" value={summary.buy_per_dumpling} from={BUY_FROM} />
      </div>
      <p className="muted">
        Today&apos;s prices, at{' '}
        {qty === null ? 'your volume' : <Num tip={sourceOf('qty_per_day', assumptions.qty_per_day)}>{whole(qty)} dumplings a day</Num>}
        , folding by {summary.labor_mode}. {doing}
      </p>
    </section>
  )
}
