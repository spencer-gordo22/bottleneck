// Everything you can change to try something out, in one card under the headline.
import { useRef, type ReactNode, type SyntheticEvent } from 'react'
import { money, pct, whole } from './format'
import type { Typed } from './plan'
import { signed, SLIDER, type ShockPercents } from './shocks'
import { Source } from './Source'
import type { Assumptions, Config, OptimizeResult, ShockInput } from './types'
import { usePutBack } from './useLoad'
import { FOLD_FROM, INGREDIENTS, LABELS, MAKE_FROM, workedOut } from './words'

/** [the setting, its label with its unit, step] */
const BOXES = [
  ['qty_per_day', 'dumplings / day', 1],
  ['menu_price_per_dumpling', 'menu price, $', 0.01],
  ['folders', 'staff, by hand', 1],
  ['open_days_per_year', 'days open / year', 1],
] as const
/** where the price at 0% comes from: a setting, or a series of store prices */
const PRICES: Record<ShockInput, string> = {
  pork: 'APU0000FD4101', flour: 'APU0000701111', cabbage: 'cabbage_usd_per_lb', seasoning: 'other_filling_usd_per_lb', gas: 'GASREGW', rent_energy: 'rent_energy_per_day',
}

export function InputsPanel({ plan, typed, onType, shocks, onShocks, assumptions, config, from, children }: {
  /** null until it's worked out, or when it can't be */ plan: OptimizeResult | null; typed: Typed; onType: (t: Typed) => void; shocks: ShockPercents; onShocks: (s: ShockPercents) => void
  assumptions: Assumptions; config: Config; /** where a setting's value comes from */ from: (key: string) => string; children?: ReactNode
}) {
  const mix = Number(typed.hand_share ?? config.hand_share ?? assumptions.hand_share?.value ?? 0)
  const each = Object.values(shocks)
  // a range input says nothing when set where it already is: at the biggest move, All can always go back to 0
  const furthest = each.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a))
  const shared = each.every((v) => v === furthest) ? signed(furthest) : 'mixed'
  const setAll = (all: HTMLInputElement) => onShocks(Object.fromEntries(Object.keys(shocks).map((k) => [k, Number(all.value)])) as ShockPercents)
  // pushed to where its handle already is, All gets no change event, so letting go sets the six. only after a press that
  // began on it: not a right click, a text selection that ends there, or tabbing in
  const pressed = useRef(false)
  const [mixBack, priceBack] = [usePutBack(typed, onType), usePutBack(shocks, onShocks)]
  const letGo = (e: SyntheticEvent<HTMLInputElement>) => {
    if (pressed.current) setAll(e.currentTarget)
    pressed.current = false
  }

  return (
    <section className="card stack" aria-label="Inputs">
      <div className="controls">
        {BOXES.map(([k, label, step]) => {
          const own = config[k] ?? assumptions[k]?.value ?? ''
          const shops = step === 0.01 && own !== '' ? Number(own).toFixed(2) : String(own) // $1.10, not 1.1
          return (
            <div key={k} className="field">
              <span className="label">
                <Source tip={from(k)}>{label}</Source>
              </span>
              <input type="number" min={step} step={step} aria-label={label} value={typed[k] ?? shops} placeholder={shops}
                onChange={(e) => onType({ ...typed, [k]: e.target.value })} />
            </div>
          )
        })}
      </div>
      {plan && (
        <p className="muted" aria-live="polite">
          By hand: <Source tip={`${workedOut([...MAKE_FROM, ...FOLD_FROM.hand])}\n${from('folders')}`}>{money(plan.staff.cost)}</Source> each, up to{' '}
          <Source tip={`Prep and folding, each working the longest day.\n${['folders', 'max_shift_hours', 'prep_hours_per_day', 'fold_rate_per_hr'].map(from).join('\n')}`}>
            {whole(plan.staff.most_per_day)}
          </Source>{' '}
          a day.{plan.staff.needed > plan.staff.folders && ` ${whole(plan.qty_per_day)} a day needs ${whole(plan.staff.needed)}.`}
          {plan.costs.mixed != null && ` Mixed: ${money(plan.costs.mixed)} each.`}
        </p>
      )}
      <div className="field">
        <span>
          <Source tip={from('hand_share')}>Mixed, folded by hand</Source> <strong>{pct(mix)}</strong>
        </span>
        <input type="range" min={0} max={1} step={0.05} value={mix} aria-label="Mixed, share folded by hand" aria-valuetext={pct(mix)}
          onChange={(e) => onType({ ...typed, hand_share: e.target.value })} {...mixBack} />
      </div>
      <div className="sliders">
        <div>
          <span>
            All prices <strong>{shared}</strong>
          </span>
          <input
            {...SLIDER}
            value={furthest}
            aria-label="All price change"
            aria-valuetext={shared}
            onChange={(e) => setAll(e.currentTarget)}
            onPointerDown={(e) => (priceBack.onPointerDown(), (pressed.current = e.button === 0))}
            onKeyDown={(e) => (pressed.current = /^(Arrow|Page|Home|End)/.test(e.key))}
            onPointerCancel={() => ((pressed.current = false), priceBack.onPointerCancel())}
            onPointerUp={letGo}
            onKeyUp={letGo}
          />
        </div>
        {(Object.keys(INGREDIENTS) as ShockInput[]).map((k) => (
          <div key={k}>
            <span>
              <Source tip={PRICES[k] in LABELS ? `${k === 'rent_energy' ? 'Only making needs the extra kitchen.\n' : ''}${from(PRICES[k])}`
                : `0% is the latest saved store price. Source: https://fred.stlouisfed.org/series/${PRICES[k]}`}>
                {INGREDIENTS[k]}
              </Source>{' '}
              <strong>{signed(shocks[k])}</strong>
            </span>
            <input
              {...SLIDER}
              value={shocks[k]}
              aria-label={`${INGREDIENTS[k]} price change`}
              aria-valuetext={signed(shocks[k])}
              onChange={(e) => onShocks({ ...shocks, [k]: Number(e.target.value) })}
              {...priceBack}
            />
          </div>
        ))}
      </div>
      {children}
    </section>
  )
}
