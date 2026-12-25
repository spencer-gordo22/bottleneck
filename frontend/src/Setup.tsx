// What opening the shop costs, once, and how soon the profit pays it back. The machine's price on its own too.
import { dollars, money, money3, months, pct, whole } from './format'
import { Section } from './Section'
import { signed } from './shocks'
import { Source } from './Source'
import type { Assumptions, Config, OptimizeResult } from './types'
import { Bars } from './ui'
import { INSTEAD, LABELS, PLAN } from './words'

export function Setup({ plan, assumptions, config, from }: {
  plan: OptimizeResult | null; assumptions: Assumptions; config: Config; /** where a setting's value comes from */ from: (key: string) => string
}) {
  const value = (k: string) => Number(config[k] ?? assumptions[k]?.value)
  const s = plan?.setup
  return (
    <Section id="setup" title="Setup cost and ROI">
      {!plan && <p className="muted">This shows once there's a best plan.</p>}
      {plan && !s && <p className="muted">Fill in what opening the shop costs first.</p>}
      {plan && s && (() => {
        const { items, total, roi, payback_months: payback, machine: { vs, saves_per_day: saves, payback_days: days } } = s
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
            <Bars show={dollars} rows={Object.entries(items).sort(([, a], [, b]) => b - a).map(([k, usd]) => {
              const name = LABELS[k] ?? k
              return {
                name: name[0].toUpperCase() + name.slice(1), value: usd, tag: assumptions[k]?.kind === 'sourced' ? 'sourced' : 'my choice',
                tip: `${from(k)}\nNote: ${assumptions[k]?.note}`,
              }
            })} />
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
              The profit is before serving staff, the dining room and other bills, and counts{' '}
              {plan.best === 'buy' ? 'no rent' : <>only <Source tip={from('rent_energy_per_day') + (plan.shocks.rent_energy ? `\nWith ${signed(plan.shocks.rent_energy)} on it, set at the top.` : '')}>{dollars(plan.breakdown[plan.best]!.rent_energy! * plan.qty_per_day)} a day</Source> for rent and energy</>}.
              {' '}A leased shop pays far more{payback !== null && ', so the real payback is longer, or never comes'}. Buildout is a national median from 2018.
              {' '}The machine&apos;s speed is the vendor&apos;s claim, for 14–18 g dumplings, smaller than ours.
            </small>
          </>
        )
      })()}
    </Section>
  )
}
