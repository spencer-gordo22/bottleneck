// What opening the shop costs, once, and how soon the profit pays it back. The machine's price on its own too.
import { about, dollars, money, months, thousands, whole } from './format'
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
      {!plan && <p className="muted">This shows once there's a best plan.</p>}
      {plan && !s && <p className="muted">Fill in what opening the shop costs first.</p>}
      {plan && s && (() => {
        const { items, total, payback_months: payback, lean, machine: { vs, saves_per_day: saves, payback_days: days } } = s
        const year = plan.profit_per_year
        const inputs = ['qty_per_day', 'menu_price_per_dumpling', 'open_days_per_year'].map(from).join('\n')
        const tiles = [
          [thousands(total), thousands(lean.total), 'to open', `${dollars(total)}: the usual price of each piece below, added up.\nLean, the low price of each: ${dollars(lean.total)}.`],
          [about(payback), about(lean.payback_months), payback === null ? 'pays back' : 'to pay back',
            payback === null ? `A year ${year < 0 ? `loses ${dollars(-year)}` : 'earns nothing'}, so nothing pays it back.\n${inputs}`
              : `${dollars(total)} to open / ${dollars(year / 12)} profit a month = ${months(payback)}.\nLean: ${months(lean.payback_months)}.\n${inputs}`],
        ]
        return (
          <>
            <div className="tiles">
              {tiles.map(([number, low, label, tip]) => (
                <div key={label} className="card tile">
                  <p className="big"><Source tip={tip}>{number}</Source></p>
                  <span className="label">{label}</span>
                  {/* "about 2" beside "about 5 years": the unit isn't said twice */}
                  {low !== number && <small className="muted">(lean: {low.replace(/ (months|years)$/, (unit) => (number.endsWith(unit) ? '' : unit))})</small>}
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
            {!('machine_price' in items) && <p className="muted">No folding machine here: the best plan doesn&apos;t use one.</p>}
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
              Dumpling profit is before shop rent and front staff.{payback !== null && ' So the real payback is longer, or never comes.'}
              {' '}Full shop lease: <Source tip={from('shop_lease_per_month')}>{dollars(value('shop_lease_per_month'))} a month</Source>, paid either way. No cost per dumpling includes it.
              {' '}Building work and equipment: 2018 survey, adjusted for inflation to November 2026.
            </small>
          </>
        )
      })()}
    </Section>
  )
}
