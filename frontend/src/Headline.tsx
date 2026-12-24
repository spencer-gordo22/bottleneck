// Top of the page: the question, its answer (and the answer by hand, when a machine is the cheaper way), then the costs.
import type { ReactNode } from 'react'
import type { Assumptions, Config, Summary } from './types'
import { Num } from './ui'
import { BUY_FROM, FINISHED, FOLD_FROM, headline, LABELS, MAKE_FROM, margin, money, SIDE, sourceOf, whole, workedOut } from './words'

function Cost({ tone, title, value, from, children }: {
  tone: 'make' | 'buy'; title: string; value: number | null; from: string[]; children?: ReactNode
}) {
  return (
    <div className="card stack">
      <span className={`label ${tone}`}>{title}</span>
      <p className={`big ${tone}`}>
        {value === null ? 'Not worked out yet' : <Num tip={workedOut(from)}>{money(value)} a dumpling</Num>}
      </p>
      {children}
    </div>
  )
}

/** hand folding is paid by the shift; says so with the numbers for this shop */
function ShiftNote({ qty, value, assumptions }: { qty: number; value: (k: string) => number | null; assumptions: Assumptions }) {
  const [least, rate, folders] = ['min_shift_hours', 'fold_rate_per_hr', 'folders'].map(value)
  if (!least || !rate || !folders) return null
  const hours = qty / (rate * folders)
  const took = <Num tip={`${whole(qty)} dumplings a day, at ${whole(rate * folders)} an hour.`}>about {Math.round(hours * 10) / 10} hours{folders > 1 && ' each'}</Num>
  return (
    <p className="muted">
      Folding by hand is done ahead, in one go, and you pay{' '}
      {folders === 1 ? 'for a shift' : `${folders} people for a shift each`} of at least{' '}
      <Num tip={sourceOf('min_shift_hours', assumptions.min_shift_hours)}>{least} hours</Num>.{' '}
      {hours < least ? (
        <>
          Your {whole(qty)} dumplings only take {took}, so each one carries part of the unused time. Up to{' '}
          {whole(least * rate * folders)} a day, folding more adds no pay.
        </>
      ) : (
        <>Your {whole(qty)} dumplings take {took}, so you pay for the time it takes.</>
      )}
    </p>
  )
}

export function Headline(props: { summary: Summary; qty: number | null; assumptions: Assumptions; config: Config }) {
  const { summary, qty, assumptions, config } = props
  const value = (k: string) => (config[k] ?? assumptions[k]?.value ?? null) as number | null
  const parts = FINISHED.map(value)
  const ours = parts.every((g) => g !== null) ? (parts as number[]).reduce((a, b) => a + b, 0) : null
  const theirs = value('buy_dumpling_g')
  const { hand } = summary
  const price = value('menu_price_per_dumpling')
  const kept = (cost: number | null) => price !== null && cost !== null && (
    <p>
      At <Num tip={sourceOf('menu_price_per_dumpling', assumptions.menu_price_per_dumpling)}>{money(price)}</Num> on the menu, you{' '}
      <strong>{margin(price, cost, qty)}</strong>.
    </p>
  )
  const byHand = headline(hand, qty)
  const doing = summary.mode === null ? "You haven't picked making or buying yet." : `Right now you're ${SIDE[summary.mode]}.`
  return (
    <section className="stack">
      <h1>Should you make your own dumplings or buy them frozen?</h1>
      <p className="big">{headline(summary, qty)}</p>
      {(summary.fold === 'machine' || summary.break_even_fold === 'machine') && (
        <p>
          <strong>If you only fold by hand:</strong> {byHand[0].toLowerCase() + byHand.slice(1)}
        </p>
      )}
      <div className="grid-2">
        <Cost tone="make" title="Making your own costs" value={summary.make_per_dumpling} from={[...MAKE_FROM, ...FOLD_FROM[summary.fold ?? 'hand']]}>
          {summary.fold === 'machine' && (
            <p className="muted">
              with a folding machine
              {hand.make_per_dumpling !== null && <>; <Num tip={workedOut([...MAKE_FROM, ...FOLD_FROM.hand])}>{money(hand.make_per_dumpling)}</Num> if you fold by hand</>}
            </p>
          )}
          {kept(summary.make_per_dumpling)}
        </Cost>
        <Cost tone="buy" title="Buying from the supplier costs" value={summary.buy_per_dumpling} from={BUY_FROM}>
          {kept(summary.buy_per_dumpling)}
        </Cost>
      </div>
      <p className="muted">
        {price === null
          ? `Fill in ${LABELS.menu_price_per_dumpling} to see what you keep on each one.`
          : 'What you keep is before serving, the dining room and your other bills.'}
      </p>
      <p className="muted">
        Today&apos;s prices, at{' '}
        {qty === null ? 'your volume' : <Num tip={sourceOf('qty_per_day', assumptions.qty_per_day)}>{whole(qty)} dumplings a day</Num>}
        . {doing}
      </p>
      {summary.labor_mode === 'hand' && qty !== null && <ShiftNote qty={qty} value={value} assumptions={assumptions} />}
      {ours !== null && theirs !== null && (
        <p className="muted">
          A frozen dumpling weighs <Num tip={sourceOf('buy_dumpling_g', assumptions.buy_dumpling_g)}>{theirs} g</Num> and
          yours weighs <Num tip={`Your recipe: ${FINISHED.map((k) => `${LABELS[k]} ${value(k)} g`).join(', ')}.`}>{Math.round(ours * 10) / 10} g</Num>,
          so the buying cost is for enough frozen dumplings to match one of yours by weight.
        </p>
      )}
    </section>
  )
}
