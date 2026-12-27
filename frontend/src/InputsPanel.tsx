// The numbers you can change to try something out, in one card under the headline. The steamers are in Slowest step.
import { useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Kind } from './AssumptionList'
import { Flips } from './Flips'
import { commas, plainNumber, whole } from './format'
import { MOST, usable, type Typed } from './plan'
import { Section } from './Section'
import { SLIDER, type ShockPercents } from './shocks'
import { Source } from './Source'
import { PREP } from './steps'
import type { Assumptions, Config, OptimizeResult, ShockInput } from './types'
import { Problem } from './ui'
import { capital, INGREDIENTS, LABELS, speedNote, storePrice } from './words'

/** [the setting, its label, a press of an arrow, the least the arrows go to, its unit] */
const BOXES = [
  ['qty_per_day', 'Dumplings a day', 10, 1],
  ['menu_price_per_dumpling', 'Menu price', 0.05, 0.05, '$'],
  ['folders', 'Staff', 1, 1],
  ['open_days_per_year', 'Days open', 1, 1],
] as const
/** where the price at 0% comes from: a setting, or a series of store prices */
const PRICES: Record<ShockInput, string> = {
  pork: 'APU0000FD4101', flour: 'APU0000701111', cabbage: 'cabbage_usd_per_lb', seasoning: 'other_filling_usd_per_lb', gas: 'APUS49A74714', rent_energy: 'rent_energy_per_day',
}

/** the sign beside a number, and how it's read out */
const UNITS = { $: 'dollars', '%': 'percent', '/hr': 'per hour' }

/** a number to type or step. what you type stays as it is until you leave the box, also when it's no number yet, like "-". then it gets its commas */
export function NumberBox({ id, label, name = label, unit, tip, tag, value, own, step, min, max, placeholder, onChange, onStep }: {
  id?: string; label: string; /** read out when the label alone isn't enough */ name?: string; unit?: keyof typeof UNITS; /** where the number comes from */ tip?: string; /** sourced or my choice */ tag?: ReactNode
  value: string; /** the shop's own number, which reset goes back to */ own: string; step: number; min: number; max?: number; placeholder?: string
  /** undefined = back to the shop's own */ onChange: (value: string | undefined) => void; /** when an arrow moves more than this one number */ onStep?: (by: number) => void
}) {
  const [text, setText] = useState<string | null>(null)
  const shown = text ?? commas(value)
  const within = (n: number) => Math.min(max ?? Infinity, Math.max(min, n))
  const set = (s: string) => onChange(s === '' || Number(s) === Number(own) ? undefined : s)
  const move = (by: number) => {
    setText(null)
    if (onStep) onStep(by)
    else set(within(Number(value) + by).toFixed(step < 1 ? 2 : 0)) // no 1.1500000000000001
  }
  const arrow = (word: string, sign: string, by: number) => <button aria-label={`${name} ${word}`} onClick={() => move(by)}>{sign}</button>
  return (
    <div className="field" id={id}>
      <span className="label">
        {tip ? <Source tip={tip}>{label}{tag}</Source> : label}
        {value !== own && (
          <button className="source-of reset" aria-label={`Reset ${name}`} title={`Back to ${unit === '$' ? '$' : ''}${commas(own)}${unit && unit !== '$' ? unit : ''}`} onClick={(e) => {
            e.currentTarget.closest('.field')!.querySelector<HTMLElement>('.number button')!.focus() // this one goes away, and the focus with it
            onChange(undefined)
          }}>
            ↺
          </button>
        )}
      </span>
      <div className="number">
        {arrow('down', '▼', -step)}
        {unit === '$' && <span aria-hidden="true">$</span>}
        {/* type=number shows no commas. a box that goes under 0 never gets to 1,000, and keeps it: an iPhone's decimal keys have no minus */}
        <input {...(min < 0 ? { type: 'number', step: 'any' } : { inputMode: 'decimal' })} role="spinbutton" aria-valuenow={value === '' ? undefined : Number(value)} aria-valuemin={min} aria-valuemax={max}
          aria-label={unit ? `${name}, ${UNITS[unit]}` : name} value={shown} placeholder={placeholder ?? commas(own)}
          onChange={(e) => {
            setText(e.target.value)
            const s = plainNumber(step < 1 ? e.target.value.replace(/,(?=\d{0,2}$)/, '.') : e.target.value) // some phones only have a comma for the cents
            if (!s && e.target.value.trim()) return // a stray letter doesn't lose the number before it
            set(s && unit === '%' ? String(Math.round(within(Number(s)))) : s) // a percent is whole and within its limits. the server says what's wrong with the rest
          }}
          onBlur={() => setText(null)}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
            e.preventDefault() // the browser's own step would go from 200 to 201
            move(e.key === 'ArrowUp' ? step : -step)
          }} />
        {unit && unit !== '$' && shown !== '' && <span aria-hidden="true">{unit}</span>}
        {arrow('up', '▲', step)}
      </div>
    </div>
  )
}

/** a few values to pick from. which one is pressed is read back from the number itself */
function Choices({ id, label, tip, tag, options, value, own, onChange, children }: {
  id: string; label: string; tip: string; tag?: ReactNode; /** [the value, what it's called] */ options: [string, string][]
  value: string; own: string; /** undefined = back to the shop's own */ onChange: (value: string | undefined) => void; children?: ReactNode
}) {
  return (
    <div className="field wide" id={id}>
      <span className="label"><Source tip={tip}>{label}{tag}</Source></span>
      <div className="row toggle" role="group" aria-label={label}>
        {options.map(([v, name]) => <button key={name} aria-pressed={value === v} onClick={() => onChange(v === own ? undefined : v)}>{name}</button>)}
        {children}
      </div>
    </div>
  )
}

export function InputsPanel({ plan, error, typed, onType, shocks, onShocks, assumptions, config, from, children }: {
  /** null until it's worked out, or when it can't be */ plan: OptimizeResult | null; /** why it can't be */ error: string | null; typed: Typed; onType: (t: Typed) => void; shocks: ShockPercents; onShocks: (s: ShockPercents) => void
  assumptions: Assumptions; config: Config; /** where a setting's value comes from */ from: (key: string) => string; children?: ReactNode
}) {
  const shops = (k: string) => config[k] ?? assumptions[k]?.value ?? ''
  const set = (k: keyof Typed) => (value: string | undefined) => onType({ ...typed, [k]: value })
  const each = Object.values(shocks)
  const same = each.every((v) => v === each[0])
  const setAll = (to: (percent: number) => number) => onShocks(Object.fromEntries(Object.entries(shocks).map(([k, v]) => [k, to(v)])) as ShockPercents)
  /** what a box with a tag needs, whichever kind it is */
  const tagged = (k: keyof Typed) => {
    const [value, own] = [typed[k] ?? String(shops(k)), String(shops(k))]
    return { id: k, value, own, tip: from(k), tag: <> <Kind a={assumptions[k]} value={Number(value)} /></>, onChange: set(k) }
  }
  const folder = tagged('fold_rate_per_hr')
  const speed = tagged('machine_rate_per_hr')
  const swing = Number(shops('folder_day_swing'))
  const day = (by: number) => String(Math.round(Number(folder.own) * by))
  const shift = String(shops('min_shift_hours'))
  const flip = (k: keyof Typed, value: string) => {
    flushSync(() => set(k)(value))
    // the button can go with the next plan, so the focus moves on to what puts its box back
    document.getElementById(k)?.querySelector<HTMLElement>('.reset, [aria-pressed]')?.focus({ preventScroll: true })
  }
  const percent = (share: unknown) => String(Math.round(Number(share) * 100))
  /** what a box for a share needs: it's a percent there */
  const shared = (k: 'hand_share' | 'hand_scrap_pct' | 'machine_scrap_pct') => ({ unit: '%', tip: from(k), value: percent(typed[k] ?? shops(k)), own: percent(shops(k)), min: 0,
    onChange: (v: string | undefined) => set(k)(v && String(Number(v) / 100)) }) as const

  return (
    <Section id="inputs" title="Inputs">
      <div className="controls">
        {BOXES.map(([k, label, step, min, unit]) => {
          const own = unit === '$' && shops(k) !== '' ? Number(shops(k)).toFixed(2) : String(shops(k)) // $1.10, not 1.1
          return <NumberBox key={k} id={k} label={label} unit={unit} tip={from(k)} value={typed[k] ?? own} own={own} step={step} min={min} max={MOST[k]} onChange={set(k)} />
        })}
        <NumberBox label="Share by hand" step={10} max={100} {...shared('hand_share')} />
        <Choices {...folder} label="Folder's day" options={[[day(1 - swing), 'Bad'], [folder.own, 'Normal'], [day(1 + swing), 'Good']]}
          tag={<> <Kind a={assumptions.folder_day_swing} value={swing} /></>}
          tip={`People have good and bad days. Costs move only once the shift is full: a whole one is paid either way.\n${['folder_day_swing', 'fold_rate_per_hr'].map(from).join('\n')}`}>
          <small className="muted">{whole(Number(folder.value))} per hour</small>
        </Choices>
        {plan && (
          <p className="muted wide" aria-live="polite">
            {plan.staff.folders === 1 ? 'One person' : `${whole(plan.staff.folders)} people`} can fold up to{' '}
            <Source tip={`Prep and folding, each working the longest day. More dumplings take more prep too.\n${['folders', 'max_shift_hours', 'fold_rate_per_hr', ...PREP, 'hand_scrap_pct'].map(from).join('\n')}`}>
              {whole(plan.staff.most_per_day)}
            </Source>{' '}
            a day.{plan.staff.needed > plan.staff.folders && ` ${whole(plan.qty_per_day)} a day needs ${whole(plan.staff.needed)}.`}
          </p>
        )}
        {error && <div className="wide"><Problem what="work out the cheapest plan" error={error} /></div>}
      </div>
      <div>
        <span className="label">Price changes</span>
        <div className="controls changes">
          <NumberBox label="All prices" unit="%" {...SLIDER} value={same ? String(each[0]) : ''} own="0" placeholder={same ? undefined : 'mixed'}
            onChange={(v) => setAll(() => Number(v ?? 0))} onStep={(by) => setAll((v) => Math.min(SLIDER.max, Math.max(SLIDER.min, v + by)))} />
          {(Object.keys(INGREDIENTS) as ShockInput[]).map((k) => (
            <NumberBox key={k} label={INGREDIENTS[k]} name={`${INGREDIENTS[k]} price change`} unit="%" {...SLIDER} value={String(shocks[k])} own="0"
              tip={PRICES[k] in LABELS ? from(PRICES[k]) : `0% is the ${storePrice(PRICES[k])}`}
              onChange={(v) => onShocks({ ...shocks, [k]: Number(v ?? 0) })} />
          ))}
        </div>
      </div>
      <div>
        <span className="label">Bad dumplings</span>
        <div className="controls">
          <NumberBox label="By hand" name="Bad dumplings, by hand" step={1} max={50} {...shared('hand_scrap_pct')} />
          <NumberBox label="By machine" name="Bad dumplings, by machine" step={1} max={50} {...shared('machine_scrap_pct')} />
        </div>
        <small className="muted">Dumplings that tear or come out wrong. You pay for them but can&apos;t sell them. Time per step, stock and Slowest step don&apos;t count them.</small>
      </div>
      <div>
        <span className="label">Machine</span>
        <div className="controls">
          <NumberBox label="Price" name="Machine price" unit="$" step={100} min={0} {...tagged('machine_price')} />
          <NumberBox label="Speed" name="Machine speed" unit="/hr" step={100} min={1} {...speed} tip={`${speed.tip}\n${capital(speedNote(assumptions, { ...config, ...usable(typed) }, plan))}`.trim()} />
          <Choices label="Operator pay" options={[['0', 'by the minute'], [shift, `${shift}-hour minimum`]]} {...tagged('operator_min_shift_hours')} />
        </div>
      </div>
      {plan && <Flips p={plan} shift={Number(shift)} onTry={flip} />}
      {children}
    </Section>
  )
}
