// One way to write each kind of number, so the same number reads the same everywhere on the page.

/** the size of a number at this many decimals, rounded normally */
const at = (n: number, digits: number) =>
  Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
/** a minus, unless what's shown is zero */
const minus = (n: number, shown: string) => (n < 0 && /[1-9]/.test(shown) ? '−' : '')
/** a missing or broken number says so */
const known = (n: number, shown: string) => (Number.isFinite(n) ? shown : 'n/a')

const usd = (digits: number) => (n: number) => known(n, `${minus(n, at(n, digits))}$${at(n, digits)}`)
/** a price or a cost, to the cent */
export const money = usd(2)
/** a part of a cost, to a tenth of a cent */
export const money3 = usd(3)
/** a price that has to reach something, rounded up to the next cent; the sliver off keeps 0.4000000000000001 at $0.40 */
export const moneyUp = (n: number) => money(Math.ceil(n * 100 - 1e-6) / 100)

/** a profit, in whole dollars */
export const dollars = usd(0)

const share = (digits: number) => (fraction: number) =>
  known(fraction, `${minus(fraction, at(fraction * 100, digits))}${at(fraction * 100, digits)}%`)
/** a share, e.g. a margin, in whole percents */
export const pct = share(0)
/** the same to one decimal, for when whole percents hide a difference */
export const pct1 = share(1)
/** one decimal only where there is one: 69.5%, 70% */
export const pctShort = (fraction: number) => pct1(fraction).replace('.0%', '%')

/** a count, e.g. dumplings a day, in whole ones */
export const whole = (n: number) => known(n, minus(n, at(n, 0)) + at(n, 0))

/** from one price to another, worked out from the two as shown */
export function change(from: number, to: number): string {
  const by = (Math.round(to * 100) - Math.round(from * 100)) / 100
  return known(by, `${by > 0 ? '+' : ''}${money(by)}`)
}
