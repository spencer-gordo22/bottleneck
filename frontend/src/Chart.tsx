// A plain inline-svg line chart: make in orange, buy in blue, optional labelled vertical markers.
import { useId, useSyncExternalStore } from 'react'
import { linePath, ticks, type Point } from './scale'

export type Series = { name: string; tone: 'make' | 'buy' | 'make dashed'; points: Point[] }
/** a vertical line at x; with y, a dot on it too. labels take turns on four rows, one for each a chart can have, so none overlap */
export type Marker = { x: number; y?: number; label: string }

/** px wide as drawn; narrower on a phone, or its words shrink with it */
const width = () => (innerWidth < 640 ? 400 : 720)
const onResize = (changed: () => void) => {
  addEventListener('resize', changed)
  return () => removeEventListener('resize', changed)
}
const H = 320
const PAD = { left: 64, right: 20, top: 84, bottom: 44 }

export function Chart(props: {
  title: string
  series: Series[]
  markers?: Marker[]
  xLabel: string
  xFormat: (x: number) => string
  yFormat: (y: number) => string
}) {
  const { series, markers = [], xFormat, yFormat } = props
  const title = useId()
  const W = useSyncExternalStore(onResize, width, () => 720)
  const xs = series.flatMap((s) => s.points.map((p) => p.x))
  const ys = series.flatMap((s) => s.points.flatMap((p) => (p.y === null ? [] : [p.y])))
  if (!xs.length || !ys.length) return <p className="muted">Nothing to draw yet.</p>
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)]
  const yTicks = ticks(0, Math.max(...ys) * 1.05, 5, true)
  const y1 = yTicks[yTicks.length - 1] || 1
  const sx = (x: number) => PAD.left + ((x - x0) / (x1 - x0 || 1)) * (W - PAD.left - PAD.right)
  const sy = (y: number) => H - PAD.bottom - (y / y1) * (H - PAD.top - PAD.bottom)

  // a label near a side starts or ends at its line, so it stays inside the chart
  const anchor = (x: number) => (x < W / 4 ? 'start' : x > (W * 3) / 4 ? 'end' : 'middle')

  return (
    <div className="chart">
      <p id={title}>{props.title}</p>
      <div className="row">
        {series.map((s) => (
          <span key={s.name} className={`tag ${s.tone}`}>
            {s.name}
          </span>
        ))}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-labelledby={title}>
        {yTicks.map((t) => (
          <g key={t}>
            <line className="grid" x1={PAD.left} x2={W - PAD.right} y1={sy(t)} y2={sy(t)} />
            <text className="axis" x={PAD.left - 8} y={sy(t) + 4} textAnchor="end">
              {yFormat(t)}
            </text>
          </g>
        ))}
        {ticks(x0, x1, 6).map((t) => (
          <text key={t} className="axis" x={sx(t)} y={H - PAD.bottom + 18} textAnchor="middle">
            {xFormat(t)}
          </text>
        ))}
        <text className="axis" x={(PAD.left + W - PAD.right) / 2} y={H - 6} textAnchor="middle">
          {props.xLabel}
        </text>
        {markers.map((m, i) => (
          <g key={`${m.x}-${m.label}`}>
            <line className="marker" x1={sx(m.x)} x2={sx(m.x)} y1={PAD.top} y2={H - PAD.bottom} />
            <text className="marker-label" x={sx(m.x)} y={PAD.top - 10 - (i % 4) * 20} textAnchor={anchor(sx(m.x))}>
              {m.label}
            </text>
            {m.y !== undefined && <rect className="marker-dot" x={sx(m.x) - 5} y={sy(m.y) - 5} width={10} height={10} />}
          </g>
        ))}
        {series.map((s) => (
          <path key={s.name} className={`line ${s.tone}`} d={linePath(s.points, sx, sy)} />
        ))}
      </svg>
    </div>
  )
}
