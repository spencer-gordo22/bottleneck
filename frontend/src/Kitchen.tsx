// Section 3: one simulated service day at 1x-10x normal orders, by hand or machine: how busy each step is.
import { useEffect, useState } from 'react'
import { simulate } from './api'
import type { Assumptions, Config, Station } from './types'
import { Loading, Num, Problem } from './ui'
import { useLoad } from './useLoad'
import { pct, sourceOf, STATIONS, whole } from './words'

export function Kitchen({ config, assumptions, laborMode }: { config: Config; assumptions: Assumptions; laborMode: 'hand' | 'machine' }) {
  const [scale, setScale] = useState(5) // a normal day is calm; start where a step gets busy
  const [mode, setMode] = useState(laborMode)
  const [isNew, setIsNew] = useState(false) // a new folder is less steady
  const [sent, setSent] = useState(scale) // only ask the server once the slider stops moving
  useEffect(() => {
    const t = setTimeout(() => setSent(scale), 300)
    return () => clearTimeout(t)
  }, [scale])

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
      <span className="label">3 · A day in the kitchen</span>
      <h2>How busy folding, steaming and serving get on one day</h2>
      <p>At a normal day nothing is stretched; slide up to see where the kitchen breaks.</p>
      <div className="row" style={{ alignItems: 'flex-end', gap: 32 }}>
        <label className="field" style={{ flex: 1 }}>
          <span>
            How busy: <strong>{scale}×</strong> a normal day
            {normal !== null && (
              <>
                {' '}
                (<Num tip={sourceOf('orders_per_hour', assumptions.orders_per_hour)}>{whole(normal * scale)} orders</Num>)
              </>
            )}
          </span>
          <input
            type="range"
            min={1}
            max={10}
            step={1}
            value={scale}
            aria-label="How busy, compared to a normal day"
            aria-valuetext={`${scale} times a normal day`}
            onChange={(e) => setScale(Number(e.target.value))}
          />
        </label>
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
                    {pct(st.utilization)} of what it can handle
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
            {missed === 0
              ? `All ${whole(d.orders_ordered)} orders got served before closing.`
              : `${whole(missed)} of ${whole(d.orders_ordered)} orders didn't get served before closing.`}{' '}
            At the busiest step, {STATIONS[d.bottleneck].toLowerCase()}, up to {whole(d.stations[d.bottleneck].max_queue)}{' '}
            {d.stations[d.bottleneck].queue_unit} waited at once.
          </p>
          {d.mode === 'hand' && (
            <p className="muted">
              Time per dumpling varies by about {pct(d.fold_cv)} for {isNew ? 'a new' : 'an experienced'} folder, and dumplings
              waited {whole(d.stations.fold.avg_wait_minutes * 60)} seconds on average to be folded. Practice makes folding
              steadier; both fold at the same average speed here, so you only see what being steady changes.
            </p>
          )}
          <p className="muted">
            One example day: orders come in at random times through each hour, and the same settings always give the same day.
            &ldquo;Of what it can handle&rdquo; counts a half-full steamer as half used.
          </p>
        </>
      )}
    </section>
  )
}
