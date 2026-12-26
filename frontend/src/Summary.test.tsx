// made-up values only. renders to plain html with react-dom/server: no browser or extra test library
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Summary } from './Summary'
import type { Assumptions, Breakdown, Competitor, Competitors, Config, OptimizeResult } from './types'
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
  flips: { operator_hours: null, machine_rate_per_hr: null, under_qty: null }, break_even_qty: { hand: 120, machine: 40 }, headroom_pct: null, full_hit_week: null,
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
  wage_hr: a(2, 'USD/hr', 'a made-up wage'), prep_hours_per_day: a(0.45, 'hours/day', 'a made-up hour'),
  machine_rate_per_hr: { ...a(600, 'dumplings/hr', 'a made-up listing'), kind: 'sourced' },
}

const html = (p: Partial<OptimizeResult> = {}, config: Config = {}, others = competitors) => renderToStaticMarkup(
  <Summary plan={{ data: { ...plan, ...p }, error: null, loading: false }} assumptions={assumptions} config={config} competitors={others}
    from={(k) => origin(k, assumptions, config, false)} />)
const text = (...args: Parameters<typeof html>) => html(...args).replace(/<[^>]+>/g, '|').replace(/\|+/g, '|').replace(/&#x27;/g, "'")

describe('Summary', () => {
  it('is the best plan in one line and five numbers', () => {
    expect(text()).toBe('|Summary|Best plan: make with a machine.' +
      '|$0.20|cost / dumpling|75%|margin|$54|Dumpling profit / day|$5,400|Dumpling profit / year|−$0.10|vs CA median|' + // 0.80 - 0.90
      "Dumpling profit is before shop rent and front staff.| To cover rent and one front worker, you'd need about |1,234| a day at this price.|")
  })

  it('says how many a day cover the rent and a front worker, or that none do', () => {
    expect(html()).toMatch(/title="\$100 of rent a day, and \$20 for one worker at kitchen pay, [^"]*a made-up wage[^"]*">1,234</)
    const cover = { ...plan.cover!, qty: null }
    expect(text({ cover })).toContain('| |No volume| covers it at this price.|')
    expect(html({ cover })).toContain('title="Not even 10,000 a day. $100 of rent a day')
    expect(text({ cover: null })).not.toMatch(/cover|No volume/) // the lease or the hours aren't known
  })

  it('says when opening the shop is paid back, or that it never is', () => {
    const setup = { items: {}, total: 9000, roi: 0.6, payback_months: 20, lean: { items: {}, total: 1, roi: 1, payback_months: 1 }, machine: { vs: 'buy' as const, saves_per_day: 1, payback_days: 1 } }
    expect(html({ setup })).toMatch(/title="\$9,000 to open the shop \/ \$450 profit a month\. Before shop rent[^"]*">20 months<.*payback/) // 5400 / 12
    expect(text({ setup: { ...setup, payback_months: null } })).toContain('|never|payback, whole shop|')
  })

  it("says so when it's more than the steamer can cook in a day", () => {
    const kitchen = { steamer_capacity: 5, steam_minutes: 10, orders_per_hour: [1, 0, 2] } // 5 every 10 minutes for 3 hours
    expect(text({}, kitchen)).not.toContain('steamer') // 90 a day is just what it can do
    expect(text({ qty_per_day: 91 }, kitchen)).toContain('Your steamer cooks at most |90| a day. These numbers count all 91 as sold.')
    expect(text({ qty_per_day: 1e6 })).not.toContain('steamer') // not known
  })

  it('names each plan in plain words, and says a loss is a loss', () => {
    expect(text({ best: 'buy', margin: 0.475 })).toContain('Best plan: buy frozen.|$0.42|cost / dumpling|48%|margin|')
    expect(text({ best: 'hand' })).toContain('Best plan: make by hand.|$0.50|cost / dumpling|')
    expect(text({ profit_per_day: -12.4 })).toContain('|−$12|Dumpling profit / day|')
  })

  it('says the margin in whole percents, a loss with a minus', () => {
    for (const [margin, shown] of [[0.697, '70%'], [0.5, '50%'], [-0.2, '−20%']] as const) expect(text({ margin })).toContain(`|${shown}|margin|`)
  })

  it('says where every number comes from', () => {
    const tips = html()
    expect(tips).toMatch(/title="Worked out from: pork each, [^"]*machine price[^"]*">\$0\.20</)
    expect(tips).toMatch(/title="\(\$0\.80 − \$0\.20\) \/ \$0\.80\. [^"]*Menu price: \$0\.80 each\. My choice: a made-up menu">75%</)
    expect(tips).toMatch(/title="\$0\.60 a dumpling, 90 a day\. [^"]*a made-up guess">\$54</)
    expect(tips).toMatch(/title="\$54 on each day open\. [^"]*Days open a year: 100\. My choice: made up">\$5,400</)
    expect(tips).toMatch(/title="The middle price for one jiaozi is \$0\.90\.\na: \$0\.90, read 2030-01-02\. https:\/\/a\.test">−\$0\.10</) // not b, a soup dumpling
    expect(html({}, { menu_price_per_dumpling: 1.5 })).toContain('Menu price: $1.50 each. Set by a decision."')
  })

  it('says so when making with both wins, and who is paid', () => {
    const split = html({ best: 'mixed', costs: { ...plan.costs, mixed: 0.1 } }, { hand_share: 0.3 })
    expect(split).toContain('Best plan: mix hand and machine.')
    expect(split).toMatch(/title="[^"]*share by hand[^"]*both paid\.\n[^"]*">\$0\.10</)
    expect(html({ best: 'hand' })).toMatch(/title="[^"]*A folder is paid for a whole shift[^"]*">\$0\.50</)
  })

  it('says on hover that the buying cost is scaled to your dumpling weight', () => {
    const recipe = { pork_g: 4, cabbage_g: 3, wrapper_g: 1, wrapper_dough_g: 2, other_filling_g: 1, buy_dumpling_g: 5 } // the wrapper counts wet
    expect(html({ best: 'buy' }, recipe)).toMatch(/title="[^"]*A frozen dumpling weighs 5 g and yours weighs 10 g \([^"]*to match one of yours by weight\.[^"]*">\$0\.42</)
    expect(text({ best: 'buy' }, recipe)).not.toContain('weighs')
  })

  it('says what is wrong instead of a number', () => {
    const failed = renderToStaticMarkup(<Summary plan={{ data: null, error: 'fill in the wage', loading: false }} assumptions={{}} config={{}} from={String} competitors={competitors} />)
    expect(failed).toContain('work out the best plan. fill in the wage')
    expect(failed).not.toContain('tile')
    expect(text({}, {}, { ...competitors, median_per_piece: null })).not.toContain('CA median') // nothing to compare with
  })
})
