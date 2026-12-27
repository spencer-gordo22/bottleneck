// made-up values only. renders to plain html with react-dom/server: no browser or extra test library
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Summary } from './Summary'
import type { Assumptions, Breakdown, Competitor, Competitors, Config, Method, OptimizeResult } from './types'
import { origin } from './words'

const breakdown: Breakdown = {
  buy: { food: 0.1, supplier: 0.31, delivery: 0.01 },
  hand: { pork: 0.03, flour: 0.02, cabbage: 0.01, seasoning: 0.02, folding: 0.35, prep: 0.01, rent_energy: 0.05, delivery: 0.01 },
  machine: { pork: 0.03, flour: 0.02, cabbage: 0.01, seasoning: 0.02, folding: 0.03, prep: 0.01, rent_energy: 0.05, delivery: 0.01, machine: 0.02 },
  mixed: null,
}
const plan: OptimizeResult = {
  ok: true, qty_per_day: 90, menu_price: 0.8, shocks: { pork: 0, flour: 0, cabbage: 0, seasoning: 0, fuel: 0, rent_energy: 0 },
  costs: { buy: 0.42, hand: 0.5, machine: 0.2, mixed: null }, staff: { folders: 1, cost: 0.5, most_per_day: 240, needed: 1 }, breakdown, breakdown_today: breakdown, best: 'machine', best_today: 'machine', runner_up: 'buy',
  gap: { usd: 0.22, share: 0.52 }, margin: 0.75, keep_per_dumpling: 0.6, profit_per_day: 54, profit_per_year: 5400, setup: null,
  cover: { qty: 1234, lease_per_day: 100.4, worker_per_day: 20 },
  flips: { operator_hours: null, machine_rate_per_hr: null, under_qty: null }, operator: { by_minute: 'machine', on_shift: 'hand', shift_hours: 5 }, break_even_qty: { hand: 120, machine: 40 }, headroom_pct: null, full_hit_week: null,
}
const place = (name: string, per_piece: number, dumpling: Competitor['dumpling']): Competitor => ({
  name, city: 'Nowhere', item: 'made-up dumplings', pieces: 1, price: per_piece, per_piece, dumpling, kind: 'sourced', url: `https://${name}.test`, read: '2030-01-02',
})
const competitors: Competitors = {
  ok: true, competitors: [place('a', 0.9, 'jiaozi'), place('b', 3, 'soup dumpling')], median_per_piece: 0.9, menu_price: 0.8, rank: 1, of: 2,
}
const a = (value: number, unit: string, source: string) => ({ value, unit, kind: 'assumed' as const, source, note: '' })
const assumptions: Assumptions = {
  qty_per_day: a(90, 'dumplings/day', 'a made-up guess'), menu_price_per_dumpling: a(0.8, 'USD/dumpling', 'a made-up menu'),
  open_days_per_year: a(100, 'days/year', 'made up'),
  wage_hr: a(2, 'USD/hr', 'a made-up wage'),
  steamers: a(1, 'count', 'made up'),
  machine_rate_per_hr: { ...a(600, 'dumplings/hr', 'a made-up listing'), kind: 'sourced' },
}

const html = (p: Partial<OptimizeResult> = {}, config: Config = {}, others = competitors) => renderToStaticMarkup(
  <Summary plan={{ data: { ...plan, ...p }, error: null, loading: false }} assumptions={assumptions} config={config} competitors={others}
    from={(k) => origin(k, assumptions, config, false)} />)
const text = (...args: Parameters<typeof html>) => html(...args).replace(/<[^>]+>/g, '|').replace(/\|+/g, '|').replace(/&#x27;/g, "'")

describe('Summary', () => {
  const only = "|Cost only. Quality and 'handmade' aren't priced; |most small shops fold by hand|.|"

  it('is the cheapest plan in one line and five numbers', () => {
    expect(text()).toBe('|Summary|Cheapest plan: make with a machine.' +
      '|Machine wins only if the operator is existing staff paid by the minute. On a 5-hour minimum like the folder, make by hand.' +
      only + '$0.20|cost each|75%|profit margin|$54|dumpling profit a day|$5,400|dumpling profit a year|−$0.10|vs median price|' + // 0.80 - 0.90
      "Before shop rent and front staff.| To cover rent and one front worker, you'd need about |1,234| a day at this price.|")
  })

  it('says how many a day cover the rent and a front worker, or that none do', () => {
    expect(html()).toMatch(/title="\$100 of rent a day, and \$20 for one worker at kitchen pay, [^"]*Days open a year: 100[^"]*a made-up wage[^"]*">1,234</)
    const cover = { ...plan.cover!, qty: null }
    expect(text({ cover })).toContain('| |No volume| covers it at this price.|')
    expect(html({ cover })).toContain('title="Not even 10,000 a day. $100 of rent a day')
    expect(text({ cover: null })).not.toMatch(/cover|No volume/) // the lease or the hours aren't known
  })

  it("says so when it's more than the steamer can cook in a day", () => {
    const kitchen = { steamer_capacity: 5, steam_minutes: 10, orders_per_hour: [1, 0, 2] } // 5 every 10 minutes for 3 hours
    expect(text({}, kitchen)).not.toContain('steamer') // 90 a day is just what it can do
    expect(text({ qty_per_day: 91 }, kitchen)).toContain('Your steamer cooks at most |90| a day. We count all 91 as sold.')
    expect(text({ qty_per_day: 180 }, { ...kitchen, steamers: 2 })).not.toContain('steamer') // two cook twice as many
    expect(text({ qty_per_day: 181 }, { ...kitchen, steamers: 2 })).toContain('Your 2 steamers cook at most |180| a day. We count all 181 as sold.')
    expect(html({ qty_per_day: 181 }, { ...kitchen, steamers: 2 })).toMatch(/title="Full steamers, back to back, all 3 hours open\.\n.*\n.*\nSteamers: 2\. Set by a decision\."/i)
    expect(text({ qty_per_day: 1e6 })).not.toContain('steamer') // not known
  })

  it('names each plan in plain words, and says a loss is a loss', () => {
    const paid = (by_minute: Method, on_shift = by_minute) => ({ operator: { by_minute, on_shift, shift_hours: 5 } })
    expect(text({ best: 'buy', margin: 0.475, ...paid('buy') })).toContain("Cheapest plan: buy frozen.|Frozen wins however the machine's operator is paid." + only + '$0.42|cost each|48%|profit margin|')
    expect(text({ best: 'mixed', costs: { ...plan.costs, mixed: 0.1 }, ...paid('mixed') })).toContain('Cheapest plan: mix hand and machine.|Mixed wins even with the operator on a 5-hour minimum like the folder.' + only + '$0.10|cost each|')
    expect(text({ best: 'hand' })).toContain('Cheapest plan: make by hand.|Machine wins only if the operator is existing staff paid by the minute. On a 5-hour minimum like the folder, make by hand.' + only + '$0.50|cost each|')
    expect(text({ profit_per_day: -12.4 })).toContain('|−$12|dumpling profit a day|')
  })

  it('says the margin in whole percents, a loss with a minus', () => {
    for (const [margin, shown] of [[0.697, '70%'], [0.5, '50%'], [-0.2, '−20%']] as const) expect(text({ margin })).toContain(`|${shown}|profit margin|`)
  })

  it('says where every number comes from', () => {
    const tips = html()
    expect(tips).toMatch(/title="My own view, not a count\. [^"]*50 dumplings a minute[^"]*https:\/\/www\.thomasnet\.com\/[^"]*">most small shops fold by hand</)
    expect(tips).toMatch(/title="Everything in the Machine bar below, added up\.">\$0\.20</)
    expect(tips).toMatch(/title="\(\$0\.80 − \$0\.20\) \/ \$0\.80\.\nMenu price: \$0\.80 each\. My choice: a made-up menu">75%</)
    expect(tips).toMatch(/title="\$0\.60 each, 90 a day\.\n[^"]*a made-up guess">\$54</)
    expect(tips).toMatch(/title="\$54 on each day open\.\nDays open a year: 100\. My choice: made up">\$5,400</)
    expect(tips).toMatch(/title="The middle Los Angeles price for one dumpling is \$0\.90\.\na: \$0\.90, read 2030-01-02\. https:\/\/a\.test">−\$0\.10</) // not b, a soup dumpling
    expect(html({}, { menu_price_per_dumpling: 1.5 })).toContain('Menu price: $1.50 each. Set by a decision."')
  })

  it('waits for a plan instead of showing a number', () => {
    const failed = renderToStaticMarkup(<Summary plan={{ data: null, error: 'fill in the wage', loading: false }} assumptions={{}} config={{}} from={String} competitors={competitors} />)
    expect(failed).toContain("This shows once there&#x27;s a cheapest plan. fill in the wage") // the inputs say it too, but they can be closed
    expect(failed).not.toContain('tile')
    expect(text({}, {}, { ...competitors, median_per_piece: null })).not.toContain('median price') // nothing to compare with
  })
})
