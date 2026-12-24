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

/** about 40 whole volumes from a quarter of today's to twice today's, stretched to reach every break-even. each break-even
 *  gets a point right under and over it, so where the lines cross is read off exactly */
export function volumes(qty: number | null, breakEvens: (number | null)[]): number[] {
  const marks = breakEvens.filter((q) => q !== null)
  const top = Math.max(2 * (qty ?? 200), ...marks.map((q) => 2 * q), 40)
  const bottom = Math.max(10, Math.min(Math.round(top / 8), ...marks.map((q) => Math.round(q * 0.6))))
  const spread = Array.from({ length: 40 }, (_, i) => Math.round(bottom * (top / bottom) ** (i / 39))) // closer together where costs bend most
  const beside = marks.flatMap((q) => [Math.max(1, Math.floor(q)), Math.ceil(q)])
  return [...new Set([...spread, ...beside])].sort((x, y) => x - y)
}
