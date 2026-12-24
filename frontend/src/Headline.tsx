// Top of the page: the question, where making beats buying, and what a dumpling costs each way.
import type { ReactNode } from 'react'
import type { Assumptions, Config, Summary } from './types'
import { Num } from './ui'
import { BUY_FROM, FINISHED, FOLD_FROM, headline, LABELS, MAKE_FROM, margin, money, sourceOf, workedOut } from './words'

function Cost({ tone, title, value, tip, children }: {
  tone: 'make' | 'buy'; title: string; value: number | null; tip: string; children?: ReactNode
}) {
  return (
    <div className="card stack">
      <span className={`label ${tone}`}>{title}</span>
      <p className={`big ${tone}`}>
        {value === null ? 'Not worked out yet' : <Num tip={tip}>{money(value)} a dumpling</Num>}
      </p>
      {children}
    </div>
  )
}

export function Headline(props: { summary: Summary; qty: number | null; assumptions: Assumptions; config: Config }) {
  const { summary, qty, assumptions, config } = props
  const value = (k: string) => (config[k] ?? assumptions[k]?.value ?? null) as number | null
  const parts = FINISHED.map(value)
  const ours = parts.every((g) => g !== null) ? (parts as number[]).reduce((a, b) => a + b, 0) : null
  const theirs = value('buy_dumpling_g')
  const { hand } = summary
  const byMachine = summary.fold === 'machine'
  const price = value('menu_price_per_dumpling')
  const kept = (cost: number | null) => price !== null && cost !== null && (
    <p>
      <Num tip={`Before serving, the dining room and your other bills.\n${sourceOf('menu_price_per_dumpling', assumptions.menu_price_per_dumpling)}\n${sourceOf('qty_per_day', assumptions.qty_per_day)}`}>
        {margin(price, cost, qty)}
      </Num>
    </p>
  )
  const handTip = `${workedOut([...MAKE_FROM, ...FOLD_FROM.hand])} A folder is paid for a whole shift, however few there are to fold.\n` +
    sourceOf('min_shift_hours', assumptions.min_shift_hours)
  const weights = ours === null || theirs === null ? '' :
    ` A frozen dumpling weighs ${theirs} g and yours weighs ${Math.round(ours * 10) / 10} g (${FINISHED.map((k) => `${LABELS[k]} ${value(k)} g`).join(', ')}),` +
    ` so this is for enough frozen dumplings to match one of yours by weight.\n${sourceOf('buy_dumpling_g', assumptions.buy_dumpling_g)}`
  const small = [price === null && `Fill in ${LABELS.menu_price_per_dumpling} to see what you keep on each one.`,
    (byMachine || summary.break_even_fold === 'machine') && "Machine numbers assume the vendor's 4,800/hr claim."].filter(Boolean)
  return (
    <section className="stack">
      <h1>Should you make your own dumplings or buy them frozen?</h1>
      {headline(summary, qty).map((line) => <p key={line} className="big">{line}</p>)}
      <div className="grid-2">
        <Cost tone="make" title={byMachine ? 'Making your own by machine costs' : 'Making your own costs'} value={summary.make_per_dumpling}
          tip={byMachine ? workedOut([...MAKE_FROM, ...FOLD_FROM.machine]) : handTip}>
          {kept(summary.make_per_dumpling)}
          {byMachine && hand.make_per_dumpling !== null && (
            <p className="muted">
              <Num tip={handTip}>{money(hand.make_per_dumpling)}</Num> if you fold by hand
            </p>
          )}
        </Cost>
        <Cost tone="buy" title="Buying from the supplier costs" value={summary.buy_per_dumpling} tip={workedOut(BUY_FROM) + weights}>
          {kept(summary.buy_per_dumpling)}
        </Cost>
      </div>
      {small.length > 0 && <p className="muted">{small.join(' ')}</p>}
    </section>
  )
}
