// Everything you can change to try something out, in one card under the headline.
import type { Typed } from './plan'
import { Source } from './Source'
import type { Assumptions, Config } from './types'

/** [the setting, its label with its unit, step] */
const BOXES = [
  ['qty_per_day', 'dumplings / day', 1],
  ['menu_price_per_dumpling', 'menu price, $', 0.01],
] as const

export function InputsPanel({ typed, onType, assumptions, config, from }: {
  typed: Typed; onType: (t: Typed) => void; assumptions: Assumptions; config: Config; /** where a setting's value comes from */ from: (key: string) => string
}) {
  return (
    <section className="card stack" aria-label="Inputs">
      <div className="controls">
        {BOXES.map(([k, label, step]) => {
          const shops = String(config[k] ?? assumptions[k]?.value ?? '')
          return (
            <div key={k} className="field">
              <span className="label">
                <Source tip={from(k)}>{label}</Source>
              </span>
              <input type="number" min={0} step={step} aria-label={label} value={typed[k] ?? shops} placeholder={shops}
                onChange={(e) => onType({ ...typed, [k]: e.target.value })} />
            </div>
          )
        })}
      </div>
    </section>
  )
}
