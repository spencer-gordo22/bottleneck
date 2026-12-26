// The best plan and what it earns, under the inputs.
import type { ReactNode } from 'react'
import { change, dollars, money, months, pct, whole } from './format'
import type { Assumptions, Competitors, Config, Method, OptimizeResult } from './types'
import { Section } from './Section'
import { Source } from './Source'
import { Loading, Problem } from './ui'
import type { Load } from './useLoad'
import { BUY_FROM, FINISHED, FOLD_FROM, LABELS, MAKE_FROM, PLAN, weights, workedOut } from './words'

const BEFORE = 'Before shop rent and front staff.'

function Tile({ label, tip, tone = '', children }: { label: string; tip: string; tone?: string; children: ReactNode }) {
  return (
    <div className={`card tile ${tone}`}>
      <p className="big">
        <Source tip={tip}>{children}</Source>
      </p>
      <span className="label">{label}</span>
    </div>
  )
}

/** children (the button that applies the plan) go under the numbers */
export function Summary({ plan, assumptions, config, from, competitors, children }: {
  plan: Load<OptimizeResult>; assumptions: Assumptions; config: Config
  /** where a setting's value comes from */ from: (key: string) => string; competitors: Competitors
  children?: ReactNode
}) {
  const value = (k: string) => (config[k] ?? assumptions[k]?.value ?? null) as number | null
  const grams = weights(config, assumptions)
  const costTips: Record<Method, string> = {
    machine: workedOut([...MAKE_FROM, ...FOLD_FROM.machine]),
    mixed: `${workedOut([...MAKE_FROM, ...FOLD_FROM.mixed])} The folders and the machine's operator are both paid.\n${from('hand_share')}`,
    hand: `${workedOut([...MAKE_FROM, ...FOLD_FROM.hand])} A folder is paid for a whole shift, however few there are to fold.\n${from('min_shift_hours')}`,
    buy: workedOut(BUY_FROM) + (grams === null ? '' :
      ` A frozen dumpling weighs ${grams.theirs} g and yours weighs ${Math.round(grams.ours * 10) / 10} g (${FINISHED.map((k) => `${LABELS[k]} ${value(k)} g`).join(', ')}),` +
      ` so this is for enough frozen dumplings to match one of yours by weight.\n${from('buy_dumpling_g')}`),
  }
  const rent = ({ lease_per_day: lease, worker_per_day: worker }: NonNullable<OptimizeResult['cover']>) =>
    `${dollars(lease)} of rent a day, and ${dollars(worker)} for one worker at kitchen pay, all the hours you're open.\n` +
    ['shop_lease_per_month', 'wage_hr', 'orders_per_hour'].map(from).join('\n')
  const p = plan.data
  const [batch, minutes] = [value('steamer_capacity'), value('steam_minutes')]
  const hours = (config.orders_per_hour ?? assumptions.orders_per_hour?.value ?? null) as number[] | null
  const most = batch && minutes && hours ? (batch * 60 * hours.length) / minutes : Infinity // full steamers all day
  const cost = p?.costs[p.best] ?? null
  const median = competitors.median_per_piece
  const jiaozi = competitors.competitors.filter((c) => c.dumpling === 'jiaozi')
  return (
      <Section id="summary" title="Summary">
          {plan.error && <Problem what="work out the best plan" error={plan.error} />}
          {!p && plan.loading && <Loading what="the best plan" />}
          {p && cost !== null && (
            <p className="big" aria-live="polite">
              {`Best plan: ${PLAN[p.best]}.`}
            </p>
          )}
          {p && cost !== null && (
            <div className="tiles" aria-live="polite" aria-busy={plan.loading}>
              <Tile label="cost / dumpling" tone={p.best === 'buy' ? 'buy' : 'make'} tip={costTips[p.best]}>
                {money(cost)}
              </Tile>
              <Tile label="margin" tip={`(${money(p.menu_price)} − ${money(cost)}) / ${money(p.menu_price)}. ${BEFORE}\n${from('menu_price_per_dumpling')}`}>
                {pct(p.margin)}
              </Tile>
              <Tile
                label="Dumpling profit / day"
                tip={`${money(p.keep_per_dumpling)} a dumpling, ${whole(p.qty_per_day)} a day. ${BEFORE}\n${from('qty_per_day')}`}
              >
                {dollars(p.profit_per_day)}
              </Tile>
              <Tile label="Dumpling profit / year" tip={`${dollars(p.profit_per_day)} on each day open. ${BEFORE}\n${from('open_days_per_year')}`}>
                {dollars(p.profit_per_year)}
              </Tile>
              {median !== null && (
                <Tile
                  label="vs CA median"
                  tip={`The middle price for one jiaozi is ${money(median)}.\n` +
                    jiaozi.map((c) => `${c.name}: ${money(c.per_piece)}, read ${c.read}. ${c.url}`).join('\n')}
                >
                  {change(median, p.menu_price)}
                </Tile>
              )}
              {p.setup && (
                <Tile
                  label="payback, whole shop"
                  tip={p.setup.payback_months === null ? 'Nothing is left to pay back what opening the shop costs.'
                    : `${dollars(p.setup.total)} to open the shop / ${dollars(p.profit_per_year / 12)} profit a month. ${BEFORE}`}
                >
                  {months(p.setup.payback_months)}
                </Tile>
              )}
            </div>
          )}
          {p && cost !== null && (
            <p>
              <span className="muted">Dumpling profit is before shop rent and front staff.</span>{' '}
              {p.cover && (p.cover.qty === null
                ? <><Source tip={`Not even 10,000 a day. ${rent(p.cover)}`}>No volume</Source> covers it at this price.</>
                : <>To cover rent and one front worker, you&apos;d need about <Source tip={rent(p.cover)}>{whole(p.cover.qty)}</Source> a day at this price.</>)}
            </p>
          )}
          {p && cost !== null && p.qty_per_day > most && (
            <p>
              Your steamer cooks at most{' '}
              <Source tip={`Full steamers, one after another, all ${hours!.length} hours open.\n${from('steamer_capacity')}\n${from('steam_minutes')}`}>{whole(most)}</Source>{' '}
              a day. These numbers count all {whole(p.qty_per_day)} as sold.
            </p>
          )}
          {children}
      </Section>
  )
}
