// What opening the shop costs, once, and how soon the profit pays it back.
import { dollars, months, pct } from './format'
import { Section } from './Section'
import { Source } from './Source'
import type { Assumptions, OptimizeResult } from './types'
import { Bars } from './ui'
import { LABELS, PLAN } from './words'

export function Setup({ plan, assumptions, from }: {
  plan: OptimizeResult | null; assumptions: Assumptions; /** where a setting's value comes from */ from: (key: string) => string
}) {
  const s = plan?.setup
  return (
    <Section id="setup" title="Setup cost and ROI">
      {plan && !s && <p className="muted">Fill in what opening the shop costs first.</p>}
      {plan && s && (() => {
        const { items, total, roi, payback_months: payback } = s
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
          </>
        )
      })()}
    </Section>
  )
}
