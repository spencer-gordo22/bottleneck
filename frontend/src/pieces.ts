// The pieces a cost is cut into on the page, and which of them makes the best way the cheapest.
import { money } from './format'
import type { OptimizeResult } from './types'
import { WAYS } from './words'

/** parts = its parts in the answer's breakdown */
export const PIECES = [
  { key: 'ingredients', name: 'Ingredients', parts: ['pork', 'flour', 'cabbage', 'seasoning', 'food'] },
  { key: 'labor', name: 'Labor', parts: ['folding', 'prep'] },
  { key: 'machine', name: 'Machine', parts: ['machine'] },
  { key: 'rent', name: 'Kitchen costs', parts: ['rent_energy'] },
  { key: 'supplier', name: 'Supplier', parts: ['supplier'] },
  { key: 'delivery', name: 'Delivery gas', parts: ['delivery'] },
] as const

/** a piece to the cent; one too small for that says so */
export const cents = (usd: number) => (usd && money(usd) === '$0.00' ? 'under $0.01' : money(usd))

/** what a piece costs a dumpling; 0 for a way that has none of it */
export const worth = (breakdown: Record<string, number>, parts: readonly string[]) => parts.reduce((sum, k) => sum + (breakdown[k] ?? 0), 0)

/** what the sentence compares. folding is labor and machine together: the machine costs some of the labor it saves */
const COMPARED = PIECES.filter((p) => p.key !== 'machine').map(({ key, name, parts }) =>
  key === 'labor' ? { name: 'folding', parts: [...parts, 'machine'] } : { name: name.toLowerCase(), parts })
const RIVALS = [['buy', 'for frozen'], ['hand', 'by hand'], ['machine', 'by machine']] as const

/** why it wins: against each other way, the piece where the best one saves the most */
export function whyBest({ best, runner_up, costs, breakdown }: Pick<OptimizeResult, 'best' | 'runner_up' | 'costs' | 'breakdown'>): string {
  const [name, other] = [best, runner_up].map((m) => WAYS.find(([way]) => way === m)![1])
  const [cost, next] = [costs[best] ?? NaN, costs[runner_up] ?? NaN]
  if (Math.abs(next - cost) < 1e-9) return `${name} and ${other.toLowerCase()} both cost ${money(cost)}.`
  const saves = new Map<string, { ours: number; theirs: string[] }>() // ways that lose on the same piece share a clause
  for (const [m, by] of RIVALS) {
    const [mine, its] = [breakdown[best], breakdown[m]] as (Record<string, number> | null)[]
    if (m === best || !mine || !its) continue
    const [top] = COMPARED.map((p) => ({ name: p.name, ours: worth(mine, p.parts), theirs: worth(its, p.parts) }))
      .filter((p) => p.theirs > Math.max(p.ours, 0) && money(p.ours) !== money(p.theirs)) // the reader has to see a difference
      .sort((x, y) => y.theirs - y.ours - (x.theirs - x.ours))
    if (!top) continue
    const { theirs } = saves.get(top.name) ?? saves.set(top.name, { ours: top.ours, theirs: [] }).get(top.name)!
    theirs.push(top.name === 'supplier' ? money(top.theirs) : `${money(top.theirs)} ${by}`)
  }
  const clauses = [...saves].map(([piece, { ours, theirs }]) => {
    const against = theirs.join(' or ')
    if (ours !== 0) return `${piece} ${piece.endsWith('costs') ? 'are' : piece.endsWith('s') ? 'cost' : 'costs'} ${cents(ours)}, not ${against}`
    return piece === 'supplier' ? `no supplier's ${against}` : `no ${piece} (${against})`
  })
  const close = money(cost) === money(next) ? ', by under a cent' : '' // the totals beside the bars read the same
  return `${name} wins at ${money(cost)}${close}${clauses.length ? `: ${clauses.join(', and ')}` : ''}.`
}
