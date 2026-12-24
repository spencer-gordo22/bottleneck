// Top of the page: the one-sentence answer, then make vs buy per dumpling today.
import type { Assumptions, Config, Summary } from './types'
import { Num } from './ui'
import { BUY_FROM, FOLD_FROM, headline, LABELS, MAKE_FROM, money, SIDE, sourceOf, whole, workedOut } from './words'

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

const RECIPE = ['pork_g', 'cabbage_g', 'wrapper_g', 'other_filling_g']

export function Headline(props: { summary: Summary; qty: number | null; assumptions: Assumptions; config: Config }) {
  const { summary, qty, assumptions, config } = props
  const value = (k: string) => (config[k] ?? assumptions[k]?.value ?? null) as number | null
  const parts = RECIPE.map(value)
  const ours = parts.every((g) => g !== null) ? (parts as number[]).reduce((a, b) => a + b, 0) : null
  const theirs = value('buy_dumpling_g')
  const doing = summary.mode === null ? "You haven't picked making or buying yet." : `Right now you're ${SIDE[summary.mode]}.`
  return (
    <section className="stack">
      <span className="label">The short answer</span>
      <h1>{headline(summary, qty)}</h1>
      <div className="grid-2">
        <Cost tone="make" title="Making your own costs" value={summary.make_per_dumpling} from={[...MAKE_FROM, ...FOLD_FROM[summary.labor_mode]]} />
        <Cost tone="buy" title="Buying from the supplier costs" value={summary.buy_per_dumpling} from={BUY_FROM} />
      </div>
      <p className="muted">
        Today&apos;s prices, at{' '}
        {qty === null ? 'your volume' : <Num tip={sourceOf('qty_per_day', assumptions.qty_per_day)}>{whole(qty)} dumplings a day</Num>}
        , folding by {summary.labor_mode}. {doing}
      </p>
      {summary.labor_mode === 'hand' && qty !== null && <ShiftNote qty={qty} value={value} assumptions={assumptions} />}
      {ours !== null && theirs !== null && (
        <p className="muted">
          A frozen dumpling weighs <Num tip={sourceOf('buy_dumpling_g', assumptions.buy_dumpling_g)}>{theirs} g</Num> and
          yours weighs <Num tip={`Your recipe: ${RECIPE.map((k) => `${LABELS[k]} ${value(k)} g`).join(', ')}.`}>{Math.round(ours * 10) / 10} g</Num>,
          so the buying cost is for enough frozen dumplings to match one of yours by weight.
        </p>
      )}
    </section>
  )
}
