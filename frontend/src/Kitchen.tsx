// The slowest step: simulated service days at 1x-10x normal orders, by hand or machine: how busy each step is.
import { useState } from 'react'
import { simulate } from './api'
import { pct, whole } from './format'
import type { Assumptions, Config, Range, SimulationResult, Station } from './types'
import { Section } from './Section'
import { Source } from './Source'
import { Loading, Problem } from './ui'
import { useLoad, usePutBack, useSettled } from './useLoad'
import { sourceOf, STATIONS } from './words'

const hours1 = (h: number) => `${h.toFixed(h < 0.1 ? 2 : 1)} h`
/** the lowest to the highest day, "71–86%"; empty when both show the same */
const spread = ({ min, max }: Range, as: (n: number) => string) =>
  as(min) === as(max) ? '' : `${as(min).replace(/%$| h$/, '')}–${as(max)}`
/** the average of a count: 0 only when every day was */
const count = ({ avg }: Range) => (avg > 0 && avg < 1 ? '<1' : whole(avg))
const Small = ({ children }: { children: string }) => children && <small className="muted whole"> {children}</small>

/** the settings behind a step's numbers; by hand and to order, folding depends on the folder's practice */
const from = (d: SimulationResult, step: Station) => ({
  fold: d.mode === 'machine' ? ['machine_rate_per_hr'] : d.practice === 'experienced' ? ['fold_rate_per_hr', 'learning_rate', 'first_batch', 'fold_cv_hand']
    : d.practice === 'new' ? ['fold_rate_per_hr', 'fold_cv_new'] : ['fold_rate_per_hr'],
  steam: ['steamer_capacity', 'steam_minutes', 'steam_max_wait_minutes'],
  serve: ['serve_minutes_per_order'],
})[step]

/** folding done before opening: no bar, only the hours it took and the dumplings it left for the next step */
const FoldedAhead = ({ mode, at_open, hours, staff, prep, longest, speed, size, day }: Pick<SimulationResult, 'mode'> & NonNullable<SimulationResult['folded_stock']> & { /** people folding */ staff: number; /** hours a day */ prep: number; longest: number; /** where they come from */ speed: string; size: string; day: string }) => {
  const work = prep + hours.avg * staff // the hours are for all of them together
  const folders = mode === 'hand' ? Math.ceil(work / longest - 1e-9) : 1 // as in the cost: a hair over a full day isn't one more
  return <>
    <div className="bar-row">
      <strong>{STATIONS.fold}</strong>
      <span className="no-bar">
        done before open:{' '}
        <Source tip={`Hours of folding alone, for ${mode === 'machine' ? 'the machine' : staff > 1 ? `${staff} people together` : 'one person'} at the speed the cost uses. Nothing here checks that they fit in a morning${mode === 'hand' ? ", only in a folder's day" : ''}.\n${speed}`}>
          {hours1(hours.avg)}
        </Source>
        <Small>{spread(hours, hours1)}</Small>
        {folders > staff && (
          <>
            {', '}
            <Source tip={`Prep and folding come to ${hours1(work)} on average, too long for ${staff > 1 ? `${staff} folders'` : "one folder's"} day.\n${day}`}>needs {folders} folders</Source>
          </>
        )}
      </span>
    </div>
    <div className="bar-row">
      <strong>Folded stock</strong>
      <span className="no-bar">
        <Source tip={`Folded in the morning prep block (cost model); a buffer between stations (Potter).\n${size}`}>{whole(at_open.avg)} dumplings</Source> at open
        <Small>{spread(at_open, whole)}</Small>
      </span>
    </div>
  </>
}

export function Kitchen({ config, qty, source, assumptions, laborMode }: { config: Config; /** dumplings a day */ qty: number | null; /** where a setting's value comes from */ source: (key: string) => string; assumptions: Assumptions; laborMode: 'hand' | 'machine' }) {
  const [scale, setScale] = useState(5) // a normal day is calm; start where a step gets busy
  const [picked, setPicked] = useState<'hand' | 'machine' | null>(null)
  const mode = picked ?? laborMode // the way the shop folds, also after it buys a machine
  const [ahead, setAhead] = useState(true) // before opening, as in the cost model
  const [practice, setPractice] = useState<'experienced' | 'new'>('experienced')
  const practiced = mode === 'hand' && !ahead // the only way a folder's practice changes the day
  const putBack = usePutBack(scale, setScale)
  const sent = useSettled(scale)
  // an experienced folder has practiced on what the shop folds a day; nothing else here depends on it
  const practicedOn = practiced && practice === 'experienced' && qty !== null ? { qty_per_day: qty } : {}

  const base = (config.orders_per_hour ?? assumptions.orders_per_hour?.value ?? null) as number[] | null
  const day = useLoad(
    () =>
      base === null
        ? Promise.reject(new Error('fill in orders_per_hour first'))
        : simulate({ config: { ...config, ...practicedOn, orders_per_hour: base.map((n) => n * sent) }, mode, fold_ahead: ahead, ...(practiced && { practice }) }),
    JSON.stringify([sent, mode, ahead, practiced && practice, base, config, practicedOn]),
  )
  const d = day.data
  const sources = (keys: string[]) => keys.map(source).join('\n')
  const hoursOf = (k: string) => Number(config[k] ?? assumptions[k]?.value ?? NaN)
  const staff = d?.mode === 'hand' ? hoursOf('folders') : 1 // it's one machine
  const behind = (step: Station) => sources([...from(d!, step), ...(step === 'fold' && staff > 1 ? ['folders'] : [])])
  const normal = base?.reduce((a, b) => a + b, 0) ?? null
  const each = hoursOf('dumplings_per_order')
  const busiest = d?.stations[d.bottleneck]
  const queues = busiest && spread(busiest.max_queue, whole)
  const missed = d && d.orders_unserved.max > 0
  const misses = d && spread(d.orders_unserved, whole)

  return (
    <Section id="kitchen" title="Slowest step (Potter ch. 6)"
      about="The busiest step holds up the whole kitchen. Potter calls it the bottleneck: fix it, and another step is the slowest.">
      <div className="row" style={{ alignItems: 'flex-end', gap: '12px 32px' }}>
        {/* the orders open their source, so they can't sit inside the label */}
        <div className="field" style={{ flex: '1 1 230px' }}>
          <span>
            <label htmlFor="busy">Demand:</label> <strong>{scale}×</strong> normal
            {normal !== null && (
              <>
                {', about '}
                <Source tip={sourceOf('orders_per_hour', assumptions.orders_per_hour)}>{whole(normal * scale)} orders</Source>{each > 0 && ` (${whole(normal * scale * each)} dumplings)`}
              </>
            )}
          </span>
          <input
            id="busy"
            type="range"
            min={1}
            max={10}
            step={1}
            value={scale}
            aria-label="How busy, compared to a normal day"
            aria-valuetext={`${scale} times a normal day`}
            onChange={(e) => setScale(Number(e.target.value))}
            {...putBack}
          />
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
              Experienced
            </button>
            <button aria-pressed={practice === 'new'} onClick={() => setPractice('new')}>
              New
            </button>
            {d?.practice && (
              <Source
                label="What practice changes"
                tip={`${d.practice === 'new' ? 'A new' : 'An experienced'} folder folds ${whole(d.fold_rate_per_hr)} dumplings an hour, and the time for each one varies by about ${pct(d.fold_cv)}. An experienced folder's speed is what the learning curve gives by week 16. The cost above keeps the new folder's speed: the shift is paid either way, until there's more work than fits in it.\n${sources(from(d, 'fold'))}`}
              >
                ?
              </Source>
            )}
          </div>
        )}
      </div>
      {day.error && <Problem what="run the kitchen days" error={day.error} />}
      {!d && day.loading && <Loading what="the kitchen days" />}
      {d && (
        <>
          <div className="stack" aria-busy={day.loading}>
            {d.order.map((s) => {
              const st = d.stations[s]
              if (!st) return d.folded_stock && <FoldedAhead key={s} mode={d.mode} {...d.folded_stock} staff={staff} speed={behind(s)} size={sources(['dumplings_per_order'])}
                prep={hoursOf('prep_hours_per_day')} longest={hoursOf('max_shift_hours')} day={sources(['prep_hours_per_day', 'max_shift_hours'])} />
              const slowest = busiest && pct(st.utilization.avg) === pct(busiest.utilization.avg) // a tie as shown is a tie
              return (
                <div key={s} className={`bar-row${slowest ? ' bottleneck' : ''}`}>
                  <strong>{STATIONS[s]}</strong>
                  <div className="bar" role="img" aria-label={`${STATIONS[s]}: ${pct(st.utilization.avg)} of what it can handle`}>
                    <div style={{ width: pct(Math.min(1, st.utilization.avg)) }} />
                  </div>
                  <span>
                    <Source tip={`How much of what it could ${s} in a day it does.${s === 'steam' ? ` It runs ${pct(st.busy.avg)} of the day; a half-full steamer counts as half used.` : ''}${st.utilization.min < st.utilization.max ? ` The small numbers are the lowest and highest of the ${d.days} days.` : ''}\n${behind(s)}`}>
                      {pct(st.utilization.avg)}
                    </Source>{' '}
                    used
                    <Small>{spread(st.utilization, pct)}</Small>
                    {Math.abs(st.busy.avg - st.utilization.avg) > 0.05 && <span className="muted">, running {pct(st.busy.avg)} of the day</span>}
                    {slowest && (
                      <>
                        {' '}
                        <span className="tag">busiest</span>
                      </>
                    )}
                  </span>
                </div>
              )
            })}
          </div>
          <p aria-live="polite" aria-busy={day.loading}>
            <Source
              tip={`Served or not by closing time, on average over ${d.days} simulated days. An order that comes in just before closing can't be done in time and counts as unserved. Orders come in at random times through each hour, and the same settings always give the same ${d.days} days.${d.fold_ahead ? ' Folding ahead assumes the shop folds exactly enough for each day.' : ''}${busiest ? ` The most ${busiest.queue_unit} waiting for ${STATIONS[d.bottleneck].toLowerCase()} at once in a day: ${count(busiest.max_queue)} on average${queues && `, ${queues} over the ${d.days} days`}.` : ''}`}
            >
              {`${missed ? `${count(d.orders_unserved)} of` : 'All'} ${whole(d.orders_ordered.avg)} orders`}
            </Source>{' '}
            {missed ? 'unserved' : 'served'}
            {misses && <small className="muted">, {misses} over {d.days} days</small>}
          </p>
          <small className="muted">Average of {d.days} simulated days.{normal !== null && each > 0 && ` Normal is ${whole(normal * each)} dumplings a day, whatever you type at the top.`}</small>
        </>
      )}
    </Section>
  )
}
