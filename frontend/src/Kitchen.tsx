// Bottlenecks: one simulated service day at 1x-10x normal orders, by hand or machine: how busy each step is.
import { useState } from 'react'
import { simulate } from './api'
import { pct, whole } from './format'
import type { Assumptions, Config, Station } from './types'
import { Source } from './Source'
import { Loading, Problem } from './ui'
import { useLoad, useSettled } from './useLoad'
import { sourceOf, STATIONS } from './words'

export function Kitchen({ config, assumptions, laborMode }: { config: Config; assumptions: Assumptions; laborMode: 'hand' | 'machine' }) {
  const [scale, setScale] = useState(5) // a normal day is calm; start where a step gets busy
  const [mode, setMode] = useState(laborMode)
  const [isNew, setIsNew] = useState(false) // a new folder is less steady
  const sent = useSettled(scale)

  const base = (config.orders_per_hour ?? assumptions.orders_per_hour?.value ?? null) as number[] | null
  const day = useLoad(
    () =>
      base === null
        ? Promise.reject(new Error('fill in orders_per_hour first'))
        : simulate({ config: { ...config, orders_per_hour: base.map((n) => n * sent), ...(isNew && { dumplings_folded: 0 }) }, mode }),
    JSON.stringify([sent, mode, isNew, base, config]),
  )
  const d = day.data
  const normal = base?.reduce((a, b) => a + b, 0) ?? null
  const missed = d ? d.orders_ordered - d.orders_served : 0

  return (
    <section id="kitchen" className="card stack">
      <h2>Bottlenecks and variability (Potter ch. 6)</h2>
      <div className="row" style={{ alignItems: 'flex-end', gap: 32 }}>
        {/* the orders open their source, so they can't sit inside the label */}
        <div className="field" style={{ flex: 1 }}>
          <span>
            <label htmlFor="busy">How busy:</label> <strong>{scale}×</strong> a normal day
            {normal !== null && (
              <>
                {' '}
                (<Source tip={sourceOf('orders_per_hour', assumptions.orders_per_hour)}>{whole(normal * scale)} orders</Source>)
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
          />
        </div>
        <div className="row toggle" role="group" aria-label="How dumplings get folded">
          <button aria-pressed={mode === 'hand'} onClick={() => setMode('hand')}>
            Fold by hand
          </button>
          <button aria-pressed={mode === 'machine'} onClick={() => setMode('machine')}>
            Fold by machine
          </button>
        </div>
        {mode === 'hand' && (
          <div className="row toggle" role="group" aria-label="How practiced the folder is">
            <button aria-pressed={!isNew} onClick={() => setIsNew(false)}>
              Experienced folder
            </button>
            <button aria-pressed={isNew} onClick={() => setIsNew(true)}>
              New folder
            </button>
            {d?.mode === 'hand' && (
              <Source label="What practice changes" tip={`Practice makes folding steadier; both fold at the same average speed here. Time per dumpling varies by about ${pct(d.fold_cv)} for ${isNew ? 'a new' : 'an experienced'} folder, and dumplings waited ${whole(d.stations.fold.avg_wait_minutes * 60)} seconds on average to be folded.`}>
                ?
              </Source>
            )}
          </div>
        )}
      </div>
      {day.error && <Problem what="run the kitchen day" error={day.error} />}
      {!d && day.loading && <Loading what="the kitchen day" />}
      {d && (
        <>
          <div className="stack">
            {(Object.keys(STATIONS) as Station[]).map((s) => {
              const st = d.stations[s]
              const slowest = s === d.bottleneck
              return (
                <div key={s} className={`bar-row${slowest ? ' bottleneck' : ''}`}>
                  <strong>{STATIONS[s]}</strong>
                  <div className="bar" role="img" aria-label={`${STATIONS[s]}: ${pct(st.utilization)} of what it can handle`}>
                    <div style={{ width: pct(Math.min(1, st.utilization)) }} />
                  </div>
                  <span>
                    <Source tip={`How much of what it could ${s} in a day it does.${s === 'steam' ? ' A half-full steamer counts as half used.' : ''}`}>
                      {pct(st.utilization)}
                    </Source>{' '}
                    of what it can handle
                    {Math.abs(st.busy - st.utilization) > 0.05 && <span className="muted">, running {pct(st.busy)} of the day</span>}
                    {slowest && (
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
          <p>
            <Source
              tip={`One example day: orders come in at random times through each hour, and the same settings always give the same day. At the busiest step, ${STATIONS[d.bottleneck].toLowerCase()}, up to ${whole(d.stations[d.bottleneck].max_queue)} ${d.stations[d.bottleneck].queue_unit} waited at once.`}
            >
              {missed === 0 ? `All ${whole(d.orders_ordered)} orders` : `${whole(missed)} of ${whole(d.orders_ordered)} orders`}
            </Source>{' '}
            {missed === 0 ? 'got served before closing.' : "didn't get served before closing."}
          </p>
        </>
      )}
    </section>
  )
}
