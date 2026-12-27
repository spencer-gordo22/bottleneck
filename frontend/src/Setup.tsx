// What opening the shop costs, once, and how soon the profit pays it back. The machine's price on its own too.
import { about, cash, dollars, money, months, thousands, whole } from './format'
import { Section } from './Section'
import { Source } from './Source'
import type { Assumptions, Config, OptimizeResult } from './types'
import { Bars } from './ui'
import { capital, INSTEAD, NAMES, shown, speedNote } from './words'

export function Setup({ plan, assumptions, config, from }: {
  plan: OptimizeResult | null; assumptions: Assumptions; config: Config; /** where a setting's value comes from */ from: (key: string) => string
}) {
  const value = (k: string) => Number(config[k] ?? assumptions[k]?.value)
  const s = plan?.setup
  const speed = speedNote(assumptions, config, plan)
  const [listing, duty, freight] = ['machine_listing_price', 'machine_duty_pct', 'machine_freight'].map(value)
  return (
    <Section id="setup" title="Setup cost">
      {!plan && <p className="muted">This shows once there's a cheapest plan.</p>}
      {plan && !s && <p className="muted">Fill in what opening the shop costs first.</p>}
      {plan && s && (() => {
        const { items, total, payback_months: payback, lean, machine: { vs, saves_per_day: saves, payback_days: days } } = s
        const { profit_per_day: profit, cover } = plan
        const inputs = ['qty_per_day', 'menu_price_per_dumpling', 'open_days_per_year', 'shop_lease_per_month', 'wage_hr', 'orders_per_hour'].map(from).join('\n')
        const left = cover ? profit - cover.lease_per_day - cover.worker_per_day : 0
        const month = (left * value('open_days_per_year')) / 12
        const sum = cover && `${money(profit)} profit a day − ${money(cover.lease_per_day)} rent − ${money(cover.worker_per_day)} for one front worker = ${money(left)} a day`
        const never = !cover ? "needs the shop's rent and opening hours" : profit <= 0 ? "doesn't even cover its own costs"
          : `At ${whole(plan.qty_per_day)} a day, dumpling profit doesn't cover rent and a front worker. ${cover.qty === null ? 'No volume does at this price.' : `You need about ${whole(cover.qty)} a day.`}`
        const far = payback !== null && payback > 240 // over 20 years is as good as never
        // "about 2" beside "about 5 years": the unit isn't said twice
        const leaner = (low: string, number: string) => (low === number ? '' : `(lean: ${low.replace(/ (months|years)$/, (unit) => (number.endsWith(unit) ? '' : unit))})`)
        const tiles = [
          [thousands(total), leaner(thousands(lean.total), thousands(total)), 'to open', `${dollars(total)}: the usual price of each piece below, added up.\nLean, the low price of each: ${dollars(lean.total)}.`],
          payback === null ? [cover ? 'Never at this volume' : 'Not known', never, 'payback', `${cover ? `${sum}, so nothing pays it back` : "It's worked out after rent and one front worker"}.\n${inputs}`]
            : [far ? 'Never at this volume' : about(payback), far ? 'it would take over 20 years' : leaner(about(lean.payback_months), about(payback)), far ? 'payback' : 'to pay back', `${sum}.\n${money(left)} x ${whole(value('open_days_per_year'))} days open / 12 = ${cash(month)} a month.\n` +
              `${dollars(total)} to open / ${cash(month)} a month = ${months(payback)}.\nLean: ${months(lean.payback_months)}.\n${inputs}`],
        ]
        return (
          <>
            <div className="tiles">
              {tiles.map(([number, note, label, tip]) => (
                <div key={label} className="card tile">
                  <p className="big"><Source tip={tip}>{number}</Source></p>
                  <span className="label">{label}</span>
                  {note && <small className="muted">{note}</small>}
                </div>
              ))}
            </div>
            <Bars show={dollars} rows={Object.entries(items).sort(([, a], [, b]) => b - a).map(([k, usd]) => ({
              name: k === 'steamer_price' ? `Extra steamer${usd > value(k) ? 's' : ''}` : capital(NAMES[k] ?? k), value: usd, tag: assumptions[k]?.kind === 'sourced' && value(k) === assumptions[k].value ? 'sourced' : 'my choice',
              note: `${k}_lean` in assumptions ? `lean ${dollars(lean.items[k])}` : undefined,
              tip: [k, `${k}_lean`].filter((x) => x in assumptions).map((x) => `${from(x)}\nNote: ${assumptions[x].note}`).join('\n'),
            }))} />
            {'machine_price' in items && Math.abs(listing * (1 + duty) + freight - value('machine_price')) < 1 && ( // a price you set yourself has no parts
              <p className="muted">
                Machine price: <Source tip={from('machine_listing_price')}>{dollars(listing)}</Source> in China +{' '}
                <Source tip={from('machine_duty_pct')}>{dollars(listing * duty)}</Source> duty +{' '}
                <Source tip={from('machine_freight')}>{dollars(freight)}</Source> shipping.
                {/* the note finishes the sentence, so the other rate stays beside its source */}
                {assumptions.machine_duty_pct?.note && ` Duty: ${shown({ value: duty, unit: 'fraction' })} ${assumptions.machine_duty_pct.note}.`}
              </p>
            )}
            {'machine_price' in items && speed && (
              <p className="muted">
                <Source tip={['machine_slowest_rate_per_hr', 'machine_rate_per_hr'].map(from).join('\n')}>Machine speed</Source>: {speed}
              </p>
            )}
            {!('machine_price' in items) && <p className="muted">No folding machine here: the cheapest plan doesn&apos;t use one.</p>}
            <p>
              {days === null ? (
                <Source tip={`At ${whole(plan.qty_per_day)} dumplings a day it costs ${money(-saves)} a day more than ${INSTEAD[vs]}.`}>The machine doesn&apos;t pay for itself.</Source>
              ) : (
                <>
                  The machine pays for itself in{' '}
                  <Source tip={`${dollars(value('machine_price'))} / ${money(saves)} saved on each open day, against ${INSTEAD[vs]}, at ${whole(plan.qty_per_day)} dumplings a day.\n` +
                    `It really pays back a little sooner: its cost has a share of its price in it already.\n${from('machine_price')}\n${from('machine_rate_per_hr')}`}>
                    {days < 1 ? 'under a day' : `about ${whole(days)} ${Math.round(days) === 1 ? 'day' : 'days'}`}
                  </Source>
                  .
                </>
              )}
            </p>
            <small className="muted">
              Dumpling profit is before shop rent and front staff. The shop&apos;s payback is after rent and one front worker.
              {' '}Full shop lease: <Source tip={from('shop_lease_per_month')}>{dollars(value('shop_lease_per_month'))} a month</Source>, paid either way. No cost per dumpling includes it.
              {' '}Building work and equipment: 2018 survey, adjusted for inflation to November 2026.
            </small>
          </>
        )
      })()}
    </Section>
  )
}
