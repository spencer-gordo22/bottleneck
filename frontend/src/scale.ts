// Chart math, kept apart from the component.
export type Point = { x: number; y: number | null }

/** about `count` round tick values inside [lo, hi]; with cover, the last tick reaches at least hi */
export function ticks(lo: number, hi: number, count = 5, cover = false): number[] {
  if (hi <= lo) return [lo]
  const raw = (hi - lo) / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw
  const end = cover ? Math.ceil(hi / step - 1e-9) * step : hi
  const out = []
  for (let t = Math.ceil(lo / step) * step; t <= end + step * 1e-9; t += step) out.push(Number(t.toFixed(10)))
  return out
}

/** svg path for one series; a null y breaks the line */
export function linePath(points: Point[], sx: (x: number) => number, sy: (y: number) => number): string {
  let d = ''
  let pen = false
  for (const p of points) {
    if (p.y === null) {
      pen = false
      continue
    }
    d += `${pen ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`
    pen = true
  }
  return d
}

/** about 40 whole volumes from a quarter of today's to twice today's (or twice the break-even if higher) */
export function volumes(qty: number | null, breakEven: number | null): number[] {
  const top = Math.max(2 * (qty ?? 200), 2 * (breakEven ?? 0), 40)
  const bottom = Math.max(10, Math.round(top / 8))
  const step = (top - bottom) / 39
  return [...new Set(Array.from({ length: 40 }, (_, i) => Math.round(bottom + i * step)))]
}
