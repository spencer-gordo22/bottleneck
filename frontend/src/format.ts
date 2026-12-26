// One way to write each kind of number, so the same number reads the same everywhere on the page.

/** the size of a number at this many decimals, rounded normally */
const at = (n: number, digits: number) =>
  Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
/** a minus, unless what's shown is zero */
const minus = (n: number, shown: string) => (n < 0 && /[1-9]/.test(shown) ? '−' : '')
/** a missing or broken number says so */
const known = (n: number, shown: string) => (Number.isFinite(n) ? shown : 'n/a')

/** money at this many decimals */
export const usd = (digits: number) => (n: number) => known(n, `${minus(n, at(n, digits))}$${at(n, digits)}`)
/** a price or a cost, to the cent */
export const money = usd(2)
/** the same, but in whole dollars from $100 up */
export const cash = (n: number) => usd(Math.abs(n) < 99.995 ? 2 : 0)(n)

/** a profit, in whole dollars */
export const dollars = usd(0)
/** a big amount, short: $230k. under $10,000 in whole dollars, so a small one isn't "$1k" */
export const thousands = (n: number) => known(n, Math.abs(n) < 10_000 ? dollars(n) : `${dollars(n / 1000)}k`)

/** a share in percent, at this many decimals */
export const share = (digits: number) => (fraction: number) =>
  known(fraction, `${minus(fraction, at(fraction * 100, digits))}${at(fraction * 100, digits)}%`)
/** a share, e.g. a margin, in whole percents */
export const pct = share(0)

/** a count, e.g. dumplings a day, in whole ones */
export const whole = (n: number) => known(n, minus(n, at(n, 0)) + at(n, 0))

/** a number that's text already, with commas and the decimals it has: 4418 is 4,418 and 1234.50 is 1,234.50 */
export const commas = (n: string) => n.replace(/^-?\d+/, (front) => front.replace(/\B(?=(\d{3})+$)/g, ','))
/** the number in what's typed or pasted, without its commas and $; '' while it's no number, like "-", "1e" or "0x10" */
export function plainNumber(text: string): string {
  const n = text.replace(/[$,]/g, '').trim()
  if (!/^-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(n) || !Number.isFinite(Number(n))) return ''
  return n.replace(/^(-?)0+(?=\d)/, '$1').replace(/\.$/, '') // "01500" and "4." are typed on the way to a number
}

/** the fewest decimals, from this many up, that show a number within 5% of what it is: 8.54 from 1 is 1, 1.5 from 0 is 1 */
export const decimals = (n: number, least: number): number =>
  least < 9 && Math.abs(Number(n.toFixed(least)) - n) > Math.abs(n) / 20 ? decimals(n, least + 1) : least

/** a wait: 37 months; null = it never comes */
export const months = (n: number | null) => (n === null ? 'never' : n < 0.5 ? 'under a month' : `${whole(n)} ${Math.round(n) === 1 ? 'month' : 'months'}`)
/** the same, rougher: about 14 months, and from 24 on about 2 years */
export const about = (n: number | null) => (n === null || n < 0.5 ? months(n) : `about ${Math.round(n) < 24 ? months(n) : `${whole(n / 12)} years`}`)

/** from one price to another, worked out from the two as shown */
export function change(from: number, to: number): string {
  const by = (Math.round(to * 100) - Math.round(from * 100)) / 100
  return known(by, `${by > 0 ? '+' : ''}${money(by)}`)
}
