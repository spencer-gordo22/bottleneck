// What opening the shop costs, once, and how soon the profit pays it back. The machine's price on its own too.
import { dollars, money, money3, months, pct, whole } from './format'
import { Section } from './Section'
import { Source } from './Source'
import type { Assumptions, Config, OptimizeResult } from './types'
import { Bars } from './ui'
import { INSTEAD, LABELS, PLAN } from './words'

export function Setup({ plan, assumptions, config, from }: {
  plan: OptimizeResult | null; assumptions: Assumptions; config: Config; /** where a setting's value comes from */ from: (key: string) => string
}) {
  const value = (k: string) => Number(config[k] ?? assumptions[k]?.value)
  const s = plan?.setup
  const [listing, duty, freight] = ['machine_listing_price', 'machine_duty_pct', 'machine_freight'].map(value)
  return (
    <Section id="setup" title="Setup cost and ROI">
      {!plan && <p className="muted">This shows once there's a best plan.</p>}
      {plan && !s && <p className="muted">Fill in what opening the shop costs first.</p>}
      {plan && s && (() => {
        const { items, total, roi, payback_months: payback, lean, machine: { vs, saves_per_day: saves, payback_days: days } } = s
        const year = plan.profit_per_year
        const inputs = ['qty_per_day', 'menu_price_per_dumpling', 'open_days_per_year'].map(from).join('\n')
        const tiles = [
          ['to open, once', dollars(total), 'The pieces below, added up.'],
          ['ROI / year', pct(roi ?? NaN), `${dollars(year)} profit a year / ${dollars(total)} to open.\n${inputs}`],
          [`payback${payback !== null && payback >= 24 ? `, ${(payback / 12).toFixed(1)} yr` : ''}`, months(payback),
            payback === null ? `A year ${year < 0 ? `loses ${dollars(-year)}` : 'earns nothing'}, so nothing pays it back.\n${inputs}`
              : `${dollars(total)} to open / ${dollars(year / 12)} profit a month.\n${inputs}`],
        ]
        return (
          <>
            <div className="tiles three">
              {tiles.map(([label, number, tip], i) => (
                <div key={i} className="card tile">
                  <p className="big"><Source tip={tip}>{number}</Source></p>
                  <span className="label">{label}</span>
                </div>
              ))}
            </div>
            <p>
              Lean to typical: <Source tip="The least and the usual price of each piece below, added up.">{dollars(lean.total)} to {dollars(total)}</Source> to open
              {payback !== null && `, paid back in ${months(lean.payback_months)} to ${months(payback)}`}.
            </p>
            <Bars show={dollars} rows={Object.entries(items).sort(([, a], [, b]) => b - a).map(([k, usd]) => {
              const name = LABELS[k] ?? k
              return {
                name: name[0].toUpperCase() + name.slice(1), value: usd, tag: assumptions[k]?.kind === 'sourced' ? 'sourced' : 'my choice',
                note: `${k}_lean` in assumptions ? `lean ${dollars(lean.items[k])}` : undefined,
                tip: [k, `${k}_lean`].filter((x) => x in assumptions).map((x) => `${from(x)}\nNote: ${assumptions[x].note}`).join('\n'),
              }
            })} />
            {'machine_price' in items && Math.abs(listing * (1 + duty) + freight - value('machine_price')) < 1 && ( // a price you set yourself has no parts
              <p className="muted">
                Machine price: <Source tip={from('machine_listing_price')}>{dollars(listing)}</Source> in China +{' '}
                <Source tip={from('machine_duty_pct')}>{dollars(listing * duty)}</Source> duty +{' '}
                <Source tip={from('machine_freight')}>{dollars(freight)}</Source> shipping = {dollars(value('machine_price'))}.
              </p>
            )}
            {!('machine_price' in items) && <p className="muted">No folding machine in it: the best plan is to {PLAN[plan.best]}.</p>}
            <p>
              Machine alone:{' '}
              {days === null ? (
                <Source tip={`At ${whole(plan.qty_per_day)} dumplings a day it costs ${money(-saves)} a day more than ${INSTEAD[vs]}.`}>doesn&apos;t pay back vs {INSTEAD[vs]}</Source>
              ) : (
                <>
                  <Source tip={from('machine_price')}>{dollars(value('machine_price'))}</Source> /{' '}
                  <Source tip={`(${money3(plan.costs[vs]!)} − ${money3(plan.costs.machine)}) x ${whole(plan.qty_per_day)} dumplings a day. The machine's cost has a share of its price in it already, so it really pays back a little sooner.\n${from('machine_rate_per_hr')}`}>
                    {money(saves)} a day saved
                  </Source>{' '}
                  vs {INSTEAD[vs]} = <strong>{days < 1 ? 'under a day' : `${whole(days)} ${Math.round(days) === 1 ? 'day' : 'days'}`} open</strong>
                </>
              )}
              .
            </p>
            <small className="muted">
              Dumpling profit is before shop rent and front staff{payback !== null && ', so the real payback is longer, or never comes'}.
              {' '}Full shop lease (paid either way): <Source tip={from('shop_lease_per_month')}>{dollars(value('shop_lease_per_month'))} a month</Source>, not used in cost per dumpling.
              {' '}Buildout and equipment are medians from a survey published in November 2018.
              {' '}The machine&apos;s speed is the vendor&apos;s claim. It makes 35 g dumplings too, but the vendor doesn&apos;t say how fast.
            </small>
          </>
        )
      })()}
    </Section>
  )
}
