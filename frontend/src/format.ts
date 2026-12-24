// One way to write each kind of number, so the same number reads the same everywhere on the page.

/** the size of a number at this many decimals, rounded normally */
const at = (n: number, digits: number) =>
  Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
/** a minus, unless what's shown is zero */
const minus = (n: number, shown: string) => (n < 0 && /[1-9]/.test(shown) ? '−' : '')

/** money, to the cent */
export const money = (n: number) => `${minus(n, at(n, 2))}$${at(n, 2)}`

/** a share, e.g. a margin, in whole percents */
export const pct = (fraction: number) => `${minus(fraction, at(fraction * 100, 0))}${at(fraction * 100, 0)}%`

/** a count, e.g. dumplings a day, in whole ones */
export const whole = (n: number) => minus(n, at(n, 0)) + at(n, 0)

/** from one price to another, worked out from the two as shown */
export function change(from: number, to: number): string {
  const by = (Math.round(to * 100) - Math.round(from * 100)) / 100
  return `${by > 0 ? '+' : ''}${money(by)}`
}
