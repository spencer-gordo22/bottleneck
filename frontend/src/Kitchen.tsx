// The slowest step: simulated service days at 1x-10x normal orders, by hand or machine: how busy each step is.
import { useState } from 'react'
import { simulate } from './api'
import { pct, whole } from './format'
import { Kind } from './AssumptionList'
import { NumberBox } from './InputsPanel'
import { MOST } from './plan'
import type { Assumptions, Config, Range, SimulationResult, Station } from './types'
import { Section } from './Section'
import { Source } from './Source'
import { PREP, prepMinutes } from './steps'
import { Loading, Problem } from './ui'
import { useLoad, usePutBack, useSettled } from './useLoad'
import { shown, STATIONS } from './words'

/** 69 minutes, 11 hours: whole, but a short time never becomes "0 hours" */
const time = (h: number) => (h * 60 < 0.5 ? 'under a minute' : h * 60 < 1.5 ? '1 minute' : h < 2 ? `${whole(h * 60)} minutes` : `${whole(h)} hours`)
/** the calmest and the busiest day in a sentence; empty when both show the same */
const between = ({ min, max }: Range, as: (n: number) => string, days: number, what = '') =>
  as(min) === as(max) ? '' : ` From ${as(min)} to ${as(max)}${what} over the ${days} days.`

/** dumplings a day the server simulates at most (MOST in backend/simulator.py) */
const LIMIT = 5000

const DID: Record<Station, string> = { fold: 'folds', steam: 'steams', serve: 'serves' }

/** the settings behind a step's numbers; by hand and to order, folding depends on the folder's practice */
const from = (d: SimulationResult, step: Station) => ({
  fold: d.mode === 'machine' ? ['machine_rate_per_hr'] : d.practice === 'experienced' ? ['fold_rate_per_hr', 'learning_rate', 'first_batch', 'fold_cv_hand']
    : d.practice === 'new' ? ['fold_rate_per_hr', 'fold_cv_new'] : ['fold_rate_per_hr'],
  steam: ['steamer_capacity', 'steam_minutes', 'steam_max_wait_minutes', 'steamers'],
  serve: ['serve_minutes_per_order'],
})[step]

/** the busiest step, or steps when they show the same percent */
const slowest = ({ order, stations, bottleneck }: SimulationResult) =>
  order.filter((s) => stations[s] && pct(stations[s].utilization.avg) === pct(stations[bottleneck]?.utilization.avg ?? NaN))
const named = (d: SimulationResult) => new Intl.ListFormat('en').format(slowest(d).map((s) => STATIONS[s]))

/** folding done before opening: no bar, only the time it took and the dumplings it left for the next step */
const FoldedAhead = ({ mode, fold_rate_per_hr, days, at_open, hours, staff, prep, longest, speed, size, day }: Pick<SimulationResult, 'mode' | 'fold_rate_per_hr' | 'days'> & NonNullable<SimulationResult['folded_stock']> & { /** people folding */ staff: number; /** hours a day */ prep: number; longest: number; /** where they come from */ speed: string; size: string; day: string }) => {
  const work = prep + hours.avg * staff // the hours are for all of them together
  const folders = mode === 'hand' ? Math.ceil(work / longest - 1e-9) : 1 // as in the cost: a hair over a full day isn't one more
  return <>
    <div className="bar-row">
      <strong>{STATIONS.fold}</strong>
      <span className="no-bar">
        done before opening:{' '}
        <Source tip={`${mode === 'machine' ? 'The machine folds' : staff > 1 ? `${whole(staff)} people fold together, each` : 'One person folds'} ${whole(fold_rate_per_hr)} dumplings an hour.${between(hours, time, days)} Nothing checks that it fits in the morning.\n${speed}`}>
          {time(hours.avg)}
        </Source>
        {folders > staff && (
          <>
            {', '}
            <Source tip={`Prep and folding take longer than ${staff > 1 ? `${whole(staff)} folders` : 'one folder'} can work in a day.\n${day}`}>needs {whole(folders)} folders</Source>
          </>
        )}
      </span>
    </div>
    <div className="bar-row">
      <strong>Folded stock</strong>
      <span className="no-bar">
        <Source tip={`Folded in the morning, so no order waits for folding. Potter calls this stock a buffer.${between(at_open, whole, days)}\n${size}`}>{whole(at_open.avg)} dumplings</Source> at opening
      </span>
    </div>
  </>
}

export function Kitchen({ config, qty, source, assumptions, laborMode, steamers, onSteamers }: { config: Config; /** dumplings a day */ qty: number | null; /** where a setting's value comes from */ source: (key: string) => string; assumptions: Assumptions; laborMode: 'hand' | 'machine'
  /** as typed; undefined = the shop's own */ steamers: string | undefined; onSteamers: (value: string | undefined) => void }) {
  const [wanted, setWanted] = useState(5) // a normal day is calm; start where a step gets busy
  const [picked, setPicked] = useState<'hand' | 'machine' | null>(null)
  const mode = picked ?? laborMode // the way the shop folds, also after it buys a machine
  const [ahead, setAhead] = useState(true) // before opening, as in the cost model
  const [practice, setPractice] = useState<'experienced' | 'new'>('experienced')
  const practiced = mode === 'hand' && !ahead // the only way a folder's practice changes the day
  const putBack = usePutBack(wanted, setWanted)
  const settled = useSettled(wanted)
  // an experienced folder has practiced on what the shop folds a day; nothing else here depends on it
  const practicedOn = practiced && practice === 'experienced' && qty !== null ? { qty_per_day: qty } : {}

  const hoursOf = (k: string) => Number(config[k] ?? assumptions[k]?.value ?? NaN)
  const each = hoursOf('dumplings_per_order')
  const shape = (config.orders_per_hour ?? assumptions.orders_per_hour?.value ?? null) as number[] | null
  const sum = shape?.reduce((a, b) => a + b, 0) ?? null
  // a normal day is the dumplings a day at the top, in whole orders, spread over the hours like the shape. with one of them missing it's the shape itself
  const follows = sum !== null && sum > 0 && qty !== null && each > 0
  const normal = follows ? Math.max(1, Math.round(qty / each)) : sum
  const base = shape && normal && sum ? shape.map((n) => n * (normal / sum)) : shape // divided first: the same total is times exactly 1
  // how many normal days fit in the busiest one the server takes. a change at the top moves this at once, so what's sent is capped after settling
  const fits = normal && each > 0 ? Math.floor(LIMIT / (normal * each)) : 10
  const most = Math.min(10, Math.max(1, fits))
  const scale = Math.min(wanted, most)
  const sent = Math.min(settled, most)
  const capped = fits > 0 && fits < 10
  const day = useLoad(
    () =>
      base === null
        ? Promise.reject(new Error('fill in orders_per_hour first'))
        : simulate({ config: { ...config, ...practicedOn, orders_per_hour: base.map((n) => n * sent) }, mode, fold_ahead: ahead, ...(practiced && { practice }) }),
    JSON.stringify([sent, mode, ahead, practiced && practice, base, config, practicedOn]),
  )
  const d = day.data
  // potter, origins of efficiency (bottleneck): fix the slowest step and another one is the slowest, so it says when that moved.
  // the answer on the screen and the one before it: an error counts as an answer without a busiest step
  const [seen, setSeen] = useState<Record<'now' | 'before', SimulationResult | null>>({ now: null, before: null })
  if (d !== seen.now) setSeen({ now: d, before: seen.now })
  const was = !day.loading && seen.before && named(seen.before)
  const sources = (keys: string[]) => keys.map(source).join('\n')
  const staff = d?.mode === 'hand' ? hoursOf('folders') : 1 // it's one machine
  const behind = (step: Station) => sources([...from(d!, step), ...(step === 'fold' && staff > 1 ? ['folders'] : [])])
  const busiest = d?.stations[d.bottleneck]
  const missed = d && d.orders_unserved.max > 0
  const few = d && d.orders_unserved.avg < 1 // less than one order a day
  const own = String(assumptions.steamers?.value ?? '')
  /** what one more steamer costs, or that nobody filled it in */
  const extra = (k: string, name: string, what: string, most = '') => (assumptions[k]?.value ?? null) === null ? `${name} not filled in`
    : <>{most}<Source tip={source(k)}>{shown(assumptions[k])}</Source> {what}</>

  return (
    <Section id="kitchen" title="Slowest step (Potter on bottlenecks)"
      about="The busiest step holds up the whole kitchen. Potter calls it the bottleneck: fix it, and another step is the slowest.">
      <div className="row" style={{ alignItems: 'flex-end', gap: '12px 32px' }}>
        {/* the orders open their source, so they can't sit inside the label */}
        <div className="field" style={{ flex: '1 1 230px' }}>
          <span>
            <label htmlFor="busy">Demand:</label> <strong>{scale}×</strong> normal
            {normal !== null && (
              <>
                {', about '}
                <Source tip={follows ? `Dumplings a day ÷ order size, spread over the day like the orders each hour.\n${sources(['qty_per_day', 'dumplings_per_order', 'orders_per_hour'])}` : source('orders_per_hour')}>{whole(normal * scale)} orders</Source>{each > 0 && ` (${whole(normal * scale * each)} dumplings)`}
              </>
            )}
          </span>
          <input
            id="busy"
            type="range"
            min={1}
            max={most}
            step={1}
            value={scale}
            aria-label="How busy, compared to a normal day"
            aria-valuetext={`${scale} times a normal day`}
            aria-describedby={capped ? 'busy-cap' : undefined}
            onChange={(e) => setWanted(Number(e.target.value))}
            {...putBack}
          />
          {capped && <small className="muted" id="busy-cap">Stops at {most}×: the simulator runs {whole(LIMIT)} dumplings a day at most.</small>}
        </div>
        <div className="row toggle" role="group" aria-label="How dumplings get folded">
          <button aria-pressed={mode === 'hand'} onClick={() => setPicked('hand')}>
            Hand
          </button>
          <button aria-pressed={mode === 'machine'} onClick={() => setPicked('machine')}>
            Machine
          </button>
        </div>
        <div className="row toggle" role="group" aria-label="When dumplings get folded">
          <button aria-pressed={ahead} onClick={() => setAhead(true)}>
            Fold ahead
          </button>
          <button aria-pressed={!ahead} onClick={() => setAhead(false)}>
            Fold to order
          </button>
        </div>
        {practiced && (
          <div className="row toggle" role="group" aria-label="How practiced the folder is" style={{ flexBasis: '100%' }}>
            <button aria-pressed={practice === 'experienced'} onClick={() => setPractice('experienced')}>
              Experienced folder
            </button>
            <button aria-pressed={practice === 'new'} onClick={() => setPractice('new')}>
              New folder
            </button>
            {d?.practice && (
              <Source
                label="What practice changes"
                tip={`${d.practice === 'new' ? 'A new' : 'An experienced'} folder folds ${whole(d.fold_rate_per_hr)} dumplings an hour. The time for each one varies by about ${pct(d.fold_cv)}. Experienced means after 16 weeks of practice (Potter's learning curve, ch. 7). The costs above use the new folder's speed. A shift costs the same until it's full.\n${sources(from(d, 'fold'))}`}
              >
                ?
              </Source>
            )}
          </div>
        )}
        <div className="controls steamers">
          <NumberBox label="Steamers" tip={source('steamers')} tag={<> <Kind a={assumptions.steamers} value={Number(steamers ?? own)} /></>} value={steamers ?? own} own={own} step={1} min={1} max={MOST.steamers}
            onChange={(typed) => {
              const n = typed && String(Math.min(MOST.steamers!, Math.max(1, Math.round(Number(typed))))) // so the server never has to refuse it
              onSteamers(n === own ? undefined : n)
            }} />
          <p className="muted">
            Each extra one: {extra('steamer_price', 'price', 'to buy (not NSF certified; a certified one costs much more)')}, {extra('steamer_energy_per_day', 'running cost', 'to run', 'up to ')}.
          </p>
        </div>
      </div>
      {day.error && <Problem what="run the kitchen days" error={day.error} />}
      {!d && day.loading && <Loading what="the kitchen days" />}
      {d && (
        <>
          <div className="stack" aria-busy={day.loading}>
            {d.order.map((s) => {
              const st = d.stations[s]
              if (!st) return d.folded_stock && <FoldedAhead key={s} mode={d.mode} fold_rate_per_hr={d.fold_rate_per_hr} days={d.days} {...d.folded_stock} staff={staff} speed={behind(s)} size={sources(['dumplings_per_order'])}
                prep={(prepMinutes(hoursOf, d.folded_stock.at_open.avg) ?? NaN) / 60} longest={hoursOf('max_shift_hours')} day={sources([...PREP, 'max_shift_hours'])} />
              const slow = slowest(d).includes(s)
              return (
                <div key={s} className={`bar-row${slow ? ' bottleneck' : ''}`}>
                  <strong>{STATIONS[s]}</strong>
                  <div className="bar" role="img" aria-label={`${STATIONS[s]}: ${pct(st.utilization.avg)} busy`}>
                    <div style={{ width: pct(Math.min(1, st.utilization.avg)) }} />
                  </div>
                  <span>
                    <Source tip={`What it ${DID[s]} in a day, out of the most it could${s === 'fold' ? `: ${whole(d.fold_rate_per_hr)} dumplings an hour${staff > 1 ? ' each' : ''}` : ''}.${s === 'steam' ? ` A steamer runs ${pct(st.busy.avg)} of the day on average, but a half-full one counts as half busy.` : ''}${between(st.utilization, pct, d.days)}\n${behind(s)}`}>
                      {pct(st.utilization.avg)} busy
                    </Source>
                    {slow && (
                      <>
                        {' '}
                        <span className="tag">busiest step</span>
                      </>
                    )}
                  </span>
                </div>
              )
            })}
          </div>
          <p aria-live="polite" aria-busy={day.loading}>
            Busiest step{was && was !== named(d) ? ` moved: ${was} → ` : ': '}<strong>{named(d)}</strong>.
          </p>
          {d.fold_ahead && <p className="muted">Pick Fold to order to see how busy folding gets.</p>}
          <p aria-live="polite" aria-busy={day.loading}>
            <Source
              tip={`Counted at closing time.${between(d.orders_unserved, whole, d.days, ' not served')} An order just before closing comes too late, so it counts as not served. Orders come at random times, but the same settings always give the same days.${d.fold_ahead ? ' Folding ahead assumes you fold exactly enough each day.' : ''}${busiest ? ` Most ${busiest.queue_unit} waiting for ${STATIONS[d.bottleneck].toLowerCase()} at once: ${busiest.max_queue.avg > 0 && busiest.max_queue.avg < 1 ? 'under 1' : whole(busiest.max_queue.avg)} on average.${between(busiest.max_queue, whole, d.days)}` : ''}`}
            >
              {`${!missed ? 'All' : few ? 'Almost all' : `${whole(d.orders_unserved.avg)} of`} ${whole(d.orders_ordered.avg)} orders`}
            </Source>{' '}
            {few ? 'served' : 'not served'}
          </p>
          <small className="muted">{missed && d.fold_ahead && 'Orders not served came in too close to closing to steam and serve. '}Average of {d.days} simulated days.{follows && ' Normal is your dumplings a day from the top.'}</small>
        </>
      )}
    </Section>
  )
}
