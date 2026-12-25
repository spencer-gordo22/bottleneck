// made-up values only. renders to plain html with react-dom/server: no browser or extra test library
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Headline } from './Headline'
import type { Typed } from './plan'
import type { Assumptions, Breakdown, Competitor, Competitors, Config, OptimizeResult } from './types'

const breakdown: Breakdown = {
  buy: { food: 0.1, supplier: 0.31, delivery: 0.01 },
  hand: { pork: 0.03, flour: 0.02, cabbage: 0.01, seasoning: 0.02, folding: 0.35, prep: 0.01, rent_energy: 0.05, delivery: 0.01 },
  machine: { pork: 0.03, flour: 0.02, cabbage: 0.01, seasoning: 0.02, folding: 0.03, prep: 0.01, rent_energy: 0.05, delivery: 0.01, machine: 0.02 },
  mixed: null,
}
const plan: OptimizeResult = {
  ok: true, qty_per_day: 90, menu_price: 0.8, target_margin: 0.7, shocks: { pork: 0, flour: 0, cabbage: 0, seasoning: 0, fuel: 0, rent_energy: 0 },
  costs: { buy: 0.42, hand: 0.5, machine: 0.2, mixed: null }, staff: { folders: 1, cost: 0.5, most_per_day: 240, needed: 1 }, breakdown, breakdown_today: breakdown, best: 'machine', best_today: 'machine', runner_up: 'buy',
  gap: { usd: 0.22, share: 0.52 }, margin: 0.75, keep_per_dumpling: 0.6, profit_per_day: 54, profit_per_year: 5400,
  flips: { operator_hours: null, machine_rate_per_hr: null, under_qty: null }, price_for_target: 0.2 / 0.3, break_even_qty: { hand: 120, machine: 40 }, headroom_pct: null, full_hit_week: null,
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
  target_margin: a(0.7, 'fraction', 'a made-up target'), open_days_per_year: a(100, 'days/year', 'made up'),
  wage_hr: a(2, 'USD/hr', 'a made-up wage'), prep_hours_per_day: a(0.45, 'hours/day', 'a made-up hour'),
  machine_rate_per_hr: { ...a(600, 'dumplings/hr', 'a made-up listing'), kind: 'sourced' },
}

const html = (p: Partial<OptimizeResult> = {}, config: Config = {}, others = competitors, typed: Typed = {}) => renderToStaticMarkup(
  <Headline plan={{ data: { ...plan, ...p }, error: null, loading: false }} typed={typed} onType={() => {}} assumptions={assumptions} config={config} competitors={others} />)
const text = (...args: Parameters<typeof html>) => html(...args).replace(/<[^>]+>/g, '|').replace(/\|+/g, '|')

describe('Headline', () => {
  it('is the title, the best plan in one line, five numbers, three to change, a bar for each way, what is in them behind a button and one small line', () => {
    expect(text()).toBe('|Optimizing a dumpling shop|Make or buy, and at what price.|Best plan: make with a machine. $0.20 a dumpling, 75% margin.' +
      '|Summary' +
      '|$0.20|cost / dumpling|$0.80|menu price|75%|margin|$0.67 for 70%|$54|profit / day|−$0.10|vs CA median' + // 0.80 - 0.90
      '|dumplings / day|menu price, $|profit margin, %' +
      '|Frozen|$0.42|Hand|$0.50|✓ Machine|$0.20' +
      '|What&#x27;s in the cost' +
      '|Vendor claim: 4,800/hr|')
  })

  describe('the line on what flips the best plan', () => {
    const flips = { operator_hours: 2.41, machine_rate_per_hr: 1104.9, under_qty: { qty: 40.6, to: 'buy' as const } }
    const line = (p: Partial<OptimizeResult>) => text(p).match(/margin\.\|(.*?)\|Summary/)?.[1].replace(/\|/g, '').replace(/\u00a0/g, ' ')

    it('is right under the plan, and not there when nothing would change it', () => {
      expect(line({ flips })).toBe('Flips to frozen if: operator ≥ 2.5 h/day · machine &lt; 1,104/hr · under 40/day.')
      expect(line({})).toBeUndefined()
      expect(html({ flips })).toMatch(/margin\.<\/p><p class="muted flips">/) // beside the sentence that's read out, not in it
    })

    it('names another plan that wins at the lower volume', () => {
      expect(line({ flips, runner_up: 'hand' })).toBe('Flips to folding by hand if: operator ≥ 2.5 h/day · machine &lt; 1,104/hr. To frozen under 40/day.')
    })

    it('shows only the parts there are', () => {
      const none = { operator_hours: null, machine_rate_per_hr: null }
      expect(line({ best: 'hand', runner_up: 'machine', flips: { ...flips, ...none } })).toBe('Flips to frozen if: under 40/day.')
      expect(line({ flips: { ...flips, under_qty: null } })).toBe('Flips to frozen if: operator ≥ 2.5 h/day · machine &lt; 1,104/hr.')
      expect(line({ flips: { ...flips, machine_rate_per_hr: 0.5, under_qty: null } })).toBe('Flips to frozen if: operator ≥ 2.5 h/day.') // not "< 0/hr"
      expect(line({ flips: { ...flips, operator_hours: 3 } })).toContain('≥ 3 h/day')
      expect(line({ flips: { ...flips, operator_hours: 24.1 } })).toBe('Flips to frozen if: machine &lt; 1,104/hr · under 40/day.') // a day has 24
    })

    it('explains each number, with its sources', () => {
      const tips = html({ flips })
      // (0.03 + 0.01) a dumpling x 90 a day / 2 an hour
      expect(tips).toMatch(/title="At 90 dumplings a day the operator is paid 1\.8 hours a day now, for prep, setup and cleaning, and folding\. At about 2\.41 the machine costs the same as frozen\.[^"]*Your choice: a made-up hour\n[^"]*Your choice: a made-up wage">operator/)
      expect(tips).toMatch(/title="The machine&#x27;s speed is the vendor&#x27;s claim, not tested\. At about 1,104\.9 dumplings an hour[^"]*Source: a made-up listing">machine/)
      expect(tips).toMatch(/title="At about 40\.6 dumplings a day, frozen and the machine cost the same\.[^"]*a made-up guess">under/)
    })
  })

  it('says when the numbers are with a price shock', () => {
    expect(text({ shocks: { pork: 0, flour: 0, cabbage: 0, seasoning: 0, fuel: 10, rent_energy: 0 } })).toContain('|With the price shocks set below. |Vendor claim')
  })

  it('names each plan in plain words, and says a loss is a loss', () => {
    expect(text({ best: 'buy', margin: 0.475 })).toContain('Best plan: buy frozen. $0.42 a dumpling, 48% margin.')
    expect(text({ best: 'hand' })).toContain('Best plan: make by hand. $0.50 a dumpling')
    expect(text({ profit_per_day: -12.4 })).toContain('|−$12|profit / day|')
  })

  it('says the price that reaches the target, and turns amber when the margin shown is under it', () => {
    expect(html()).not.toContain('warn')
    const near = { margin: 0.697, price_for_target: 1.1107 }
    expect(html(near)).toContain('warn')
    expect(text(near)).toContain('|69.7%|margin|$1.12 for 70%|') // 70% would need no higher price
    expect(text({ margin: 0.6999 })).toContain('|70%|margin|') // no decimal left to show
    expect(html({ margin: 0.6999 })).not.toContain('warn')
    const low = { margin: 0.5, price_for_target: 1.2 }
    expect(html(low)).toMatch(/<div class="card tile warn"><p class="big"><span><button [^>]*>50%</)
    expect(text(low)).toContain('|50%|margin|$1.20 for 70%|')
    expect(text({ target_margin: 0.695 })).toContain(' for 69.5%|') // the target as you typed it
  })

  it('says the same margin in the best plan line and on the tile', () => {
    const line = (p: Partial<OptimizeResult>) => text(p).match(/a dumpling, (\S+) margin\./)![1]
    for (const target_margin of [0, 0.3, 0.5, 0.7]) {
      for (const off of [0, -0.0001, 0.0001, -0.003, 0.003, -0.04, 0.04, 0.25, -0.9]) { // equal, just under, just over, far, a loss
        const p = { target_margin, margin: target_margin + off }
        expect(text(p)).toContain(`|${line(p)}|margin|`)
      }
    }
    expect([0.697, 0.6999, 0.7, 0.703, 0.5, -0.2].map((margin) => line({ margin }))).toEqual(['69.7%', '70%', '70%', '70%', '50%', '−20%'])
  })

  it('says where every number comes from', () => {
    const tips = html()
    expect(tips).toMatch(/title="Worked out from: pork in each dumpling, [^"]*price of a folding machine[^"]*">\$0\.20</)
    expect(tips).toContain('title="menu price per dumpling: $0.80 a dumpling. Your choice: a made-up menu"')
    expect(tips).toMatch(/title="\(\$0\.80 − \$0\.20\) \/ \$0\.80\. [^"]*margin you aim for: 70%\. Your choice: a made-up target">75%</)
    expect(tips).toMatch(/title="\$0\.60 a dumpling, 90 a day, \$5,400 a year\. [^"]*a made-up guess[^"]*">\$54</)
    expect(tips).toMatch(/title="The middle price for one jiaozi is \$0\.90\.\na: \$0\.90, read 2030-01-02\. https:\/\/a\.test">−\$0\.10</) // not b, a soup dumpling
    expect(tips).toMatch(/title="Machine numbers assume the vendor&#x27;s claim, not tested[^"]*">Vendor claim/)
    expect(html({}, { menu_price_per_dumpling: 1.5 })).toContain('title="menu price per dumpling: $1.50 a dumpling. Set by a decision."')
  })

  it('starts the controls at the shop’s own numbers, and says so on hover when you change one', () => {
    const inputs = (h: string) => [...h.matchAll(/<input[^>]* value="([^"]*)"/g)].map((m) => m[1])
    expect(inputs(html())).toEqual(['90', '0.8', '70'])
    expect(inputs(html({}, { menu_price_per_dumpling: 1.5 }))).toEqual(['90', '1.5', '70'])
    const mine = html({ menu_price: 2 }, {}, competitors, { price: '2', qty: '' })
    expect(inputs(mine)).toEqual(['', '2', '70'])
    expect(mine).toContain('title="You typed this. The shop&#x27;s own menu price per dumpling: $0.80 a dumpling. Your choice: a made-up menu">$2.00<')
    expect(mine).toContain('\ndumplings a day: 90 dumplings a day.') // cleared: the shop's
  })

  it('draws each cost to scale, with the best one standing out', () => {
    const bars = [...html().matchAll(/<div class="hbar ([a-z ]+)"><span class="name">([^<]+)<.*?width:([\d.]+)%/g)].map((m) => [m[2], m[1], Number(m[3])])
    expect(bars).toEqual([['Frozen', 'buy', 84], ['Hand', 'make', 100], ['✓ Machine', 'make best', 40]]) // of 0.50
    expect(html()).toMatch(/title="[^"]*A folder is paid for a whole shift[^"]*">\$0\.50</)
    expect(text({ costs: { buy: null, hand: 0.5, machine: 0.2, mixed: null } })).not.toContain('Frozen') // its cost can be blank
  })

  it('draws making with both only when the folding is split, and says so when it wins', () => {
    expect(text()).not.toContain('Mixed')
    const split = html({ best: 'mixed', costs: { ...plan.costs, mixed: 0.1 } }, { hand_share: 0.3 })
    expect(split).toContain('Best plan: make with both. $0.10 a dumpling')
    expect(split).toMatch(/✓ Mixed<.*?title="[^"]*share folded by hand when the machine folds the rest[^"]*both paid\.\n[^"]*">\$0\.10</)
  })

  it('says on hover that the buying cost is scaled to your dumpling weight', () => {
    const recipe = { pork_g: 4, cabbage_g: 3, wrapper_g: 1, wrapper_dough_g: 2, other_filling_g: 1, buy_dumpling_g: 5 } // the wrapper counts wet
    expect(html({ best: 'buy' }, recipe)).toMatch(/title="[^"]*A frozen dumpling weighs 5 g and yours weighs 10 g \([^"]*to match one of yours by weight\.[^"]*">\$0\.42</)
    expect(text({ best: 'buy' }, recipe)).not.toContain('weighs')
  })

  it('says what is wrong instead of a number', () => {
    const failed = renderToStaticMarkup(<Headline plan={{ data: null, error: 'fill in the wage', loading: false }} typed={{ qty: '0' }} onType={() => {}} assumptions={{}} config={{}} competitors={competitors} />)
    expect(failed).toContain('work out the best plan. fill in the wage')
    expect(failed).not.toContain('tile')
    expect(failed).toContain('value="0"') // still there to fix
    expect(text({}, {}, { ...competitors, median_per_piece: null })).not.toContain('CA median') // nothing to compare with
  })
})
