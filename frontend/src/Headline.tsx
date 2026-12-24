// Top of the page: the question, the best plan, and what it earns.
import type { ReactNode } from 'react'
import type { Assumptions, Competitors, Config, Method, OptimizeResult } from './types'
import { Bars, Loading, Num, Problem } from './ui'
import type { Load } from './useLoad'
import type { Typed } from './plan'
import { BUY_FROM, change, FINISHED, FOLD_FROM, LABELS, MAKE_FROM, money, moneyUp, pct1, PLAN, showValue, sourceOf, whole, workedOut } from './words'

const BEFORE = 'Before serving, the dining room and your other bills.'
const dollars = (n: number) => `${n < 0 ? '−' : ''}$${whole(Math.abs(n))}`

function Tile({ label, tip, tone = '', small, children }: {
  label: string; tip: string; tone?: string; small?: string; children: ReactNode
}) {
  return (
    <div className={`card tile ${tone}`}>
      <p className="big">
        <Num tip={tip}>{children}</Num>
      </p>
      <span className="label">{label}</span>
      {small && <p>{small}</p>}
    </div>
  )
}

/** [what you type, its label, the shop's number it stands in for, step] */
const CONTROLS = [
  ['qty', 'dumplings / day', 'qty_per_day', 1],
  ['price', 'menu price, $', 'menu_price_per_dumpling', 0.01],
  ['margin', 'target margin, %', 'target_margin', 1],
] as const

export function Headline({ plan, typed, onType, assumptions, config, competitors }: {
  plan: Load<OptimizeResult>; typed: Typed; onType: (t: Typed) => void; assumptions: Assumptions; config: Config; competitors: Competitors
}) {
  const value = (k: string) => (config[k] ?? assumptions[k]?.value ?? null) as number | null
  /** where a number comes from: what you typed, a decision, or the list */
  const from = (k: string) => {
    const shops = config[k] === undefined || !assumptions[k] ? sourceOf(k, assumptions[k])
      : `${LABELS[k]}: ${showValue({ value: value(k), unit: assumptions[k].unit })}. Set by a decision.`
    const mine = CONTROLS.find(([, , key]) => key === k)
    return mine && typed[mine[0]] ? `You typed this. The shop's own ${shops}` : shops
  }
  const parts = FINISHED.map(value)
  const ours = parts.every((g) => g !== null) ? (parts as number[]).reduce((a, b) => a + b, 0) : null
  const theirs = value('buy_dumpling_g')
  const costTips: Record<Method, string> = {
    machine: workedOut([...MAKE_FROM, ...FOLD_FROM.machine]),
    hand: `${workedOut([...MAKE_FROM, ...FOLD_FROM.hand])} A folder is paid for a whole shift, however few there are to fold.\n${from('min_shift_hours')}`,
    buy: workedOut(BUY_FROM) + (ours === null || theirs === null ? '' :
      ` A frozen dumpling weighs ${theirs} g and yours weighs ${Math.round(ours * 10) / 10} g (${FINISHED.map((k) => `${LABELS[k]} ${value(k)} g`).join(', ')}),` +
      ` so this is for enough frozen dumplings to match one of yours by weight.\n${from('buy_dumpling_g')}`),
  }
  const p = plan.data
  const cost = p?.costs[p.best] ?? null
  const median = competitors.median_per_piece
  const jiaozi = competitors.competitors.filter((c) => c.dumpling === 'jiaozi')
  return (
    <section className="stack">
      <h1>Should you make your own dumplings or buy them frozen?</h1>
      {plan.error && <Problem what="work out the best plan" error={plan.error} />}
      {!p && plan.loading && <Loading what="the best plan" />}
      {p && cost !== null && (
        <>
          <p className="big" aria-live="polite">
            {`Best plan: ${PLAN[p.best]}. ${money(cost)} a dumpling, ${pct1(p.margin)} margin.`}
          </p>
          <div className="tiles">
            <Tile label="cost / dumpling" tone={p.best === 'buy' ? 'buy' : 'make'} tip={costTips[p.best]}>
              {money(cost)}
            </Tile>
            <Tile label="menu price" tip={from('menu_price_per_dumpling')}>
              {money(p.menu_price)}
            </Tile>
            <Tile
              label="margin"
              tone={p.margin < p.target_margin ? 'warn' : ''}
              tip={`(${money(p.menu_price)} − ${money(cost)}) / ${money(p.menu_price)}. ${BEFORE}\n${from('target_margin')}`}
              small={p.margin < p.target_margin ? `${moneyUp(p.price_for_target)} for ${pct1(p.target_margin)}` : undefined}
            >
              {pct1(p.margin)}
            </Tile>
            <Tile
              label="profit / day"
              tip={`${money(p.keep_per_dumpling)} a dumpling, ${whole(p.qty_per_day)} a day, ${dollars(p.profit_per_year)} a year. ${BEFORE}\n` +
                `${from('qty_per_day')}\n${from('open_days_per_year')}`}
            >
              {dollars(p.profit_per_day)}
            </Tile>
            {median !== null && (
              <Tile
                label="vs CA median"
                tip={`The middle price for one jiaozi is ${money(median)}.\n` +
                  jiaozi.map((c) => `${c.name}: ${money(c.per_piece)}, read ${c.read}. ${c.url}`).join('\n')}
              >
                {change(p.menu_price - median)}
              </Tile>
            )}
          </div>
        </>
      )}
      <div className="controls">
        {CONTROLS.map(([k, label, key, step]) => {
          const shops = value(key) === null ? '' : String(k === 'margin' ? Math.round(value(key)! * 1000) / 10 : value(key))
          return (
            <label key={k} className="field">
              <span className="label">{label}</span>
              <input
                type="number"
                min={0}
                step={step}
                value={typed[k] ?? shops}
                placeholder={shops}
                onChange={(e) => onType({ ...typed, [k]: e.target.value })}
              />
            </label>
          )
        })}
      </div>
      {p && (
        <Bars
          rows={([['buy', 'Buy frozen'], ['hand', 'By hand'], ['machine', 'Machine']] as const).flatMap(([m, name]) => {
            const each = p.costs[m]
            return each === null ? [] : [{ name, value: each, tip: costTips[m], tone: m === 'buy' ? 'buy' as const : 'make' as const, best: m === p.best }]
          })}
        />
      )}
      <p className="muted">{p && Object.values(p.shocks).some((x) => x !== 0) && 'With the price shocks set below. '}Machine numbers assume the vendor&apos;s 4,800/hr claim.</p>
    </section>
  )
}
