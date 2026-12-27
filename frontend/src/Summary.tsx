// The cheapest plan and what it earns, under the inputs.
import type { ReactNode } from 'react'
import { change, dollars, money, pct, whole } from './format'
import type { Assumptions, Competitors, Config, OptimizeResult } from './types'
import { Section } from './Section'
import { Source } from './Source'
import { Loading } from './ui'
import type { Load } from './useLoad'
import { operatorNote, PLAN, WAYS } from './words'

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

const HANDMADE = "My own view, not a count. A busy shop that does use a machine: Nom Wah Tea Parlor in New York's Chinatown, 50 dumplings a minute, and its pleated ones are still made by hand. Read 2026-12-27.\n" +
  'https://www.thomasnet.com/insights/the-technology-pumping-out-50-dumplings-a-minute-at-chinatown-s-oldest-restaurant-a-byte-out-of-the-big-apple/'

/** children (the button that applies the plan) go under the numbers */
export function Summary({ plan, assumptions, config, from, competitors, children }: {
  plan: Load<OptimizeResult>; assumptions: Assumptions; config: Config
  /** where a setting's value comes from */ from: (key: string) => string; competitors: Competitors
  children?: ReactNode
}) {
  const value = (k: string) => (config[k] ?? assumptions[k]?.value ?? null) as number | null
  const rent = ({ lease_per_day: lease, worker_per_day: worker }: NonNullable<OptimizeResult['cover']>) =>
    `${dollars(lease)} of rent a day, and ${dollars(worker)} for one worker at kitchen pay, all the hours you're open.\n` +
    ['shop_lease_per_month', 'open_days_per_year', 'wage_hr', 'orders_per_hour'].map(from).join('\n')
  const p = plan.data
  const [batch, minutes] = [value('steamer_capacity'), value('steam_minutes')]
  const hours = (config.orders_per_hour ?? assumptions.orders_per_hour?.value ?? null) as number[] | null
  const steamers = value('steamers') ?? 1
  const most = batch && minutes && hours ? (steamers * batch * 60 * hours.length) / minutes : Infinity // full steamers all day
  const cost = p?.costs[p.best] ?? null
  const median = competitors.median_per_piece
  const shops = competitors.competitors.filter((c) => c.dumpling === 'jiaozi') // not the soup dumplings: the median leaves them out too
  return (
      <Section id="summary" title="Summary">
          {plan.error && <p className="muted">This shows once there's a cheapest plan. {plan.error}</p>}
          {!p && plan.loading && <Loading what="the cheapest plan" />}
          {p && cost !== null && (
            <p className="big" aria-live="polite">
              {`Cheapest plan: ${PLAN[p.best]}.`}
            </p>
          )}
          {p && cost !== null && <p aria-live="polite">{operatorNote(p.operator)}</p>}
          {p && cost !== null && <p className="muted">Cost only. Quality and &apos;handmade&apos; aren&apos;t priced; <Source tip={HANDMADE}>most small shops fold by hand</Source>.</p>}
          {p && cost !== null && (
            <div className="tiles" aria-live="polite" aria-busy={plan.loading}>
              <Tile label="cost each" tone={p.best === 'buy' ? 'buy' : 'make'}
                tip={`Everything in the ${WAYS.find(([way]) => way === p.best)![1]} bar below, added up.`}>
                {money(cost)}
              </Tile>
              <Tile label="profit margin" tip={`(${money(p.menu_price)} − ${money(cost)}) / ${money(p.menu_price)}.\n${from('menu_price_per_dumpling')}`}>
                {pct(p.margin)}
              </Tile>
              <Tile label="dumpling profit a day" tip={`${money(p.keep_per_dumpling)} each, ${whole(p.qty_per_day)} a day.\n${from('qty_per_day')}`}>
                {dollars(p.profit_per_day)}
              </Tile>
              <Tile label="dumpling profit a year" tip={`${dollars(p.profit_per_day)} on each day open.\n${from('open_days_per_year')}`}>
                {dollars(p.profit_per_year)}
              </Tile>
              {median !== null && (
                <Tile label="vs median price"
                  tip={`The middle Los Angeles price for one dumpling is ${money(median)}.\n` +
                    shops.map((c) => `${c.name}: ${money(c.per_piece)}, read ${c.read}. ${c.url}`).join('\n')}
                >
                  {change(median, p.menu_price)}
                </Tile>
              )}
            </div>
          )}
          {p && cost !== null && (
            <p>
              <span className="muted">Before shop rent and front staff.</span>{' '}
              {p.cover && (p.cover.qty === null
                ? <><Source tip={`Not even 10,000 a day. ${rent(p.cover)}`}>No volume</Source> covers it at this price.</>
                : <>To cover rent and one front worker, you&apos;d need about <Source tip={rent(p.cover)}>{whole(p.cover.qty)}</Source> a day at this price.</>)}
            </p>
          )}
          {p && cost !== null && p.qty_per_day > most && (
            <p>
              Your {steamers > 1 ? `${steamers} steamers cook` : 'steamer cooks'} at most{' '}
              <Source tip={`Full steamers, back to back, all ${hours!.length} hours open.\n${['steamer_capacity', 'steam_minutes', ...(steamers > 1 ? ['steamers'] : [])].map(from).join('\n')}`}>{whole(most)}</Source>{' '}
              a day. We count all {whole(p.qty_per_day)} as sold.
            </p>
          )}
          {children}
      </Section>
  )
}
