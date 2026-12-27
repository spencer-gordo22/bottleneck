// @vitest-environment jsdom
// made-up values only
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { StrictMode, useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ASSUMPTIONS, days, fakeShop, same } from './fakeShop'
import { whole } from './format'
import { Kitchen } from './Kitchen'
import type { Assumptions, Config, SimulateRequest, SimulationResult, Station } from './types'
import { origin } from './words'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const box = { steamers: undefined, onSteamers: () => {} }

it('opens on a day 5 times as busy as normal, with the slider right under the title', () => {
  const orders = { orders_per_hour: { value: [2, 3], unit: 'orders/hour, list', kind: 'assumed' as const, source: 'made up', note: '' } }
  const html = renderToStaticMarkup(<Kitchen config={{}} qty={90} source={String} assumptions={orders} laborMode="hand" {...box} />)
  expect(html).toContain('<strong>5×</strong> normal')
  expect(html).toContain('25 orders') // 5 orders on a normal day
  expect(html).toContain('</strong> normal, about ')
  expect(html).not.toMatch(/<\/h2><p>/)
})

/** the section with the page's part in it: what the box says goes into the config */
function Page({ config, assumptions, qty }: { config: Config; assumptions: Assumptions; qty: number | null }) {
  const [steamers, setSteamers] = useState<string>()
  return <Kitchen config={{ ...config, ...(steamers && { steamers: Number(steamers) }) }} qty={qty} source={(k) => origin(k, assumptions, config, k === 'steamers' && steamers !== undefined)}
    assumptions={assumptions} laborMode="hand" steamers={steamers} onSteamers={setSteamers} />
}
/** the section in a browser, with days of your own; returns the last thing asked of the server */
function start(answer: (req: SimulateRequest) => SimulationResult | Promise<SimulationResult> = days, config: Config = {}, other: object = {}, qty: number | null = 700) {
  const sent = fakeShop({ '/api/simulate': answer })
  render(<StrictMode><Page qty={qty} config={config} assumptions={{ ...ASSUMPTIONS, ...other } as unknown as Assumptions} /></StrictMode>)
  return () => sent.at(-1)![1] as SimulateRequest
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
/** what a number says when opened */
const opened = (name: string) => {
  press(name)
  const { textContent } = screen.getByRole('note')
  press(name)
  return textContent
}
const rows = () => [...document.querySelectorAll('.bar-row')].map((r) => r.textContent)

it('folds ahead at first: the hours it took and the stock it left, with no bar for folding', async () => {
  const asked = start()
  await screen.findByText('Folded stock')
  expect(asked().fold_ahead).toBe(true)
  expect(screen.getByRole('button', { name: 'Fold ahead' }).getAttribute('aria-pressed')).toBe('true')
  expect(rows()).toEqual(['Foldingdone before opening: 7 hours', 'Folded stock1,234 dumplings at opening', 'Steaming40% busy busiest step', 'Serving20% busy'])
  expect(screen.getAllByRole('img')).toHaveLength(2)
  expect(opened('7 hours')).toBe('One person folds 30 dumplings an hour. Nothing checks that it fits in the morning.\nFolding speed')
  expect(opened('1,234 dumplings')).toBe('Folded in the morning, so no order waits for folding. Potter calls this stock a buffer.\nOrder size')
  expect(opened('20% busy')).toBe('What it serves in a day, out of the most it could.\nServing time')
  expect(opened('All 9 orders')).toContain('you fold exactly enough each day')
})

it('says how many folders it takes when prep and folding are longer than one can work in a day', async () => {
  const folding = (hours: number) => start((req) => ({ ...days(req), folded_stock: { at_open: same(2000), hours: { avg: hours, min: 6, max: 20 } } }))
  const needs = () => rows()[0]!.match(/needs .*/)?.[0]
  // 9 hours a day at most, one of them prep: 5 mixes of 10 minutes and the cleanup
  for (const [hours, said] of [[7.9, undefined], [8, undefined], [8.1, 'needs 2 folders'], [17, 'needs 2 folders'], [17.1, 'needs 3 folders']] as const) {
    folding(hours)
    await screen.findByText('Folded stock')
    expect(needs()).toBe(said)
    cleanup()
  }
  folding(8.1)
  await screen.findByText('needs 2 folders')
  expect(opened('needs 2 folders')).toBe('Prep and folding take longer than one folder can work in a day.\nPrep cleanup: 10 minutes a day. My choice: made up\nMixing dough: 4 minutes a batch. My choice: made up\nMixing filling: 6 minutes a batch. My choice: made up\nMix size: 400 dumplings. My choice: made up\nLongest shift: 9 hours. My choice: made up')
  press('Machine')
  await waitFor(() => expect(needs()).toBeUndefined())
  expect(opened('8 hours')).toMatch(/^The machine folds /)
  press('Hand')
  await screen.findByText('needs 2 folders')
  press('Fold to order')
  await waitFor(() => expect(screen.queryByText('needs 2 folders')).toBeNull())
})

it('counts everyone on shift: the hours are for all of them, and it only needs more when their days are full', async () => {
  const folding = (hours: number) => start((req) => ({ ...days(req), folded_stock: { at_open: same(2000), hours: same(hours) } }), { folders: 2 })
  folding(8.4) // 16.8 hours of folding and one of prep, in two days of 9
  await screen.findByText('Folded stock')
  expect(rows()[0]).toBe('Foldingdone before opening: 8 hours')
  expect(opened('8 hours')).toMatch(/^2 people fold together, each 30 dumplings an hour\. .*\nFolding speed\n.*: 2\. Set by a decision\.$/)
  cleanup()
  folding(8.6)
  await screen.findByText('needs 3 folders')
  expect(opened('needs 3 folders')).toMatch(/^Prep and folding take longer than 2 folders can work in a day\.\n/)
  press('Machine')
  await waitFor(() => expect(rows()[0]).toBe('Foldingdone before opening: 9 hours'))
  expect(opened('9 hours')).toMatch(/^The machine folds .*\nMachine speed$/)
})

it('folds to order when asked: folding gets its bar and there is no stock', async () => {
  const asked = start()
  press('Fold to order')
  await screen.findByRole('img', { name: 'Folding: 20% busy' })
  expect(rows()[0]).toBe('Folding20% busy')
  expect(document.querySelector('.bar-row button')!.getAttribute('title')).toMatch(/^What it folds in a day, out of the most it could: 30 dumplings an hour\.\n/)
  expect(asked().fold_ahead).toBe(false)
  expect(screen.queryByText('Folded stock')).toBeNull()
  expect(opened('All 9 orders')).not.toContain('exactly enough')
})

it('says how long folding took in whole hours, and a short time in minutes', async () => {
  for (const [hours, said] of [[0.004, 'under a minute'], [0.02, '1 minute'], [0.041, '2 minutes'], [1.15, '69 minutes'], [1.99, '119 minutes'], [2, '2 hours'], [5.68, '6 hours']] as const) {
    start((req) => ({ ...days(req), folded_stock: { at_open: same(3), hours: same(hours) } }))
    await screen.findByRole('button', { name: said })
    cleanup()
  }
})

it('draws the stations in the order the shop has them', async () => {
  start((req) => ({ ...days(req), order: ['serve', 'fold', 'steam'] }))
  await screen.findByText('Folded stock')
  expect(rows().map((r) => r!.match(/^(Folded stock|[A-Z][a-z]+ing)/)![0])).toEqual(['Serving', 'Folding', 'Folded stock', 'Steaming'])
})

it('offers a new or an experienced folder only by hand and to order, where it changes something', async () => {
  const asked = start()
  const offered = () => screen.queryByRole('button', { name: 'New folder' }) !== null
  expect(offered()).toBe(false)
  press('Fold to order')
  press('New folder')
  await waitFor(() => expect(asked()).toMatchObject({ fold_ahead: false, practice: 'new' }))
  press('Machine')
  expect(offered()).toBe(false)
  await waitFor(() => expect(asked()).toMatchObject({ mode: 'machine', fold_ahead: false }))
  expect(asked()).not.toHaveProperty('practice')
})

it("says how fast and steady the folder is, and that the cost keeps the new folder's speed", async () => {
  start()
  press('Fold to order')
  await screen.findByRole('button', { name: 'What practice changes' })
  expect(opened('What practice changes')).toMatch(/^An experienced folder folds 30 dumplings an hour\. The time for each one varies by about 10%\. .* after 16 weeks .* The costs above use the new folder's speed\..*\nFolding speed\nGain from practice\nPractice so far\nExperienced folder variation$/)
  press('New folder')
  await waitFor(() => expect(opened('What practice changes')).toMatch(/^A new folder folds 20 dumplings an hour\. The time for each one varies by about 40%\..*\nFolding speed\nNew folder variation$/))
})

it('shows the averages, and the calmest and busiest day on tap', async () => {
  start((req) => {
    const r = days(req)
    const steam = { ...r.stations.steam, utilization: { avg: 0.79, min: 0.71, max: 0.86 }, busy: { avg: 0.96, min: 0.9, max: 0.99 }, max_queue: { avg: 45, min: 30, max: 62 } }
    return { ...r, folded_stock: { at_open: { avg: 994.4, min: 870, max: 1110 }, hours: { avg: 5.68, min: 4.97, max: 6.34 } },
      stations: { ...r.stations, steam }, orders_ordered: { avg: 165.7, min: 145, max: 185 }, orders_unserved: { avg: 8.2, min: 3, max: 14 } }
  })
  await screen.findByText('Orders not served came in too close to closing to steam and serve. Average of 2 simulated days.')
  expect(rows()).toEqual(['Foldingdone before opening: 6 hours', 'Folded stock994 dumplings at opening', 'Steaming79% busy busiest step', 'Serving20% busy'])
  expect(screen.getByRole('img', { name: 'Steaming: 79% busy' })).toBeTruthy()
  expect([...document.querySelectorAll('p')].at(-1)!.textContent).toBe('8 of 166 orders not served')
  expect(opened('6 hours')).toContain(' From 5 hours to 6 hours over the 2 days.')
  expect(opened('994 dumplings')).toContain(' From 870 to 1,110 over the 2 days.')
  expect(opened('79% busy')).toContain(' A steamer runs 96% of the day on average, but a half-full one counts as half busy. From 71% to 86% over the 2 days.')
  expect(opened('8 of 166 orders')).toMatch(/^Counted at closing time\. From 3 to 14 not served over the 2 days\. .* just before closing .* Most orders waiting for steaming at once: 45 on average\. From 30 to 62 over the 2 days\.$/)
})

it('calls two steps the busiest when they show the same percent', async () => {
  start((req) => ({ ...days(req), stations: { ...days(req).stations, serve: { ...days(req).stations.serve, utilization: same(0.396) } } }))
  await screen.findByText('Folded stock')
  expect(rows().slice(2)).toEqual([expect.stringMatching(/^Steaming40%.*busiest step$/), expect.stringMatching(/^Serving40%.*busiest step$/)])
})

it('says "almost all" when it missed less than one order a day, and "all" when it missed none', async () => {
  for (const [avg, max, orders, was] of [[0, 0, 'All 9 orders', 'served'], [0.6, 2, 'Almost all 9 orders', 'served'], [1, 2, '1 of 9 orders', 'not served']] as const) {
    start((req) => ({ ...days(req), orders_unserved: { avg, min: 0, max } }))
    await screen.findByText(orders)
    expect([...document.querySelectorAll('p')].at(-1)!.textContent).toBe(`${orders} ${was}`)
    const why = () => screen.queryByText(/^Orders not served came in too close to closing/)
    expect(why() !== null).toBe(max > 0)
    if (avg === 1) await waitFor(() => (press('Fold to order'), expect(why()).toBeNull())) // folding can hold them up there
    cleanup()
  }
})

it('follows the shop when it buys a machine, unless you picked a way yourself', async () => {
  fakeShop()
  const kitchen = (laborMode: 'hand' | 'machine') => <Kitchen config={{}} qty={90} source={String} assumptions={ASSUMPTIONS as unknown as Assumptions} laborMode={laborMode} {...box} />
  const pressed = () => screen.getAllByRole('button', { pressed: true })[0].textContent
  const { rerender } = render(kitchen('hand'))
  expect(pressed()).toBe('Hand')
  rerender(kitchen('machine'))
  expect(pressed()).toBe('Machine')
  fireEvent.click(screen.getByRole('button', { name: 'Hand' }))
  rerender(kitchen('machine'))
  expect(pressed()).toBe('Hand')
  await screen.findByText(/orders/)
})

it('gives an experienced folder the practice of the volume at the top, and asks nobody else about it', async () => {
  const asked = start()
  await screen.findByText('Folded stock')
  expect(asked().config).not.toHaveProperty('qty_per_day')
  press('Fold to order')
  await waitFor(() => expect(asked().config).toMatchObject({ qty_per_day: 700 }))
  press('New folder')
  await waitFor(() => expect(asked().practice).toBe('new'))
  expect(asked().config).not.toHaveProperty('qty_per_day')
})

describe('a normal day', () => {
  const six = { dumplings_per_order: { value: 6, unit: 'dumplings/order', kind: 'assumed', source: 'made up', note: '' } }
  const top = 'Average of 2 simulated days. Normal is your dumplings a day from the top.'
  const shows = () => document.querySelector('.field > span')!.textContent
  /** the hours sent for this many dumplings a day, at 5 times normal */
  const hours = async (qty: number | null, other: object = six, said = top) => {
    cleanup()
    const asked = start(days, {}, other, qty)
    await screen.findByText(said)
    return asked().config!.orders_per_hour as number[]
  }

  it('is the dumplings a day at the top in whole orders, spread over the hours like the shape', async () => {
    expect(await hours(32)).toEqual([10, 15]) // 5.3 orders are 5, what the shape adds up to: sent as it is
    expect(shows()).toBe('Demand: 5× normal, about 25 orders (150 dumplings)')
    expect(await hours(60)).toEqual([20, 30])
    expect(shows()).toBe('Demand: 5× normal, about 50 orders (300 dumplings)')
    expect(opened('50 orders')).toBe('Dumplings a day ÷ order size, spread over the day like the orders each hour.\nDumplings a day: 100. My choice: made up\nOrder size: 6 dumplings. My choice: made up\nOrders each hour: 2, 3. My choice: made up')
    expect((await hours(1)).map(whole)).toEqual(['2', '3']) // at least one order
    expect(shows()).toBe('Demand: 5× normal, about 5 orders (30 dumplings)')
  })

  it('is multiplied by the demand', async () => {
    const asked = start(days, {}, six, 60)
    fireEvent.change(screen.getByRole('slider'), { target: { value: '10' } })
    await waitFor(() => expect(asked().config!.orders_per_hour).toEqual([40, 60]))
    expect(shows()).toBe('Demand: 10× normal, about 100 orders (600 dumplings)')
  })

  it('is the shape itself when the dumplings, the order size or the orders are not filled in', async () => {
    const alone = 'Average of 2 simulated days.'
    for (const [qty, other] of [[null, six], [60, {}], [60, { dumplings_per_order: { ...six.dumplings_per_order, value: null } }]] as const) {
      expect(await hours(qty, other, alone)).toEqual([10, 15])
      expect(shows()).toMatch(/^Demand: 5× normal, about 25 orders/)
      expect(opened('25 orders')).toBe('Orders each hour: 2, 3. My choice: made up')
    }
    expect(await hours(60, { ...six, orders_per_hour: { ...ASSUMPTIONS.orders_per_hour, value: [0, 0] } }, alone)).toEqual([0, 0])
  })

  it('stops the demand at the busiest day the simulator takes and says so, and keeps what you picked for a smaller shop', async () => {
    const asked = fakeShop()
    const page = (qty: number) => <Page qty={qty} config={{}} assumptions={{ ...ASSUMPTIONS, ...six } as unknown as Assumptions} />
    const ordered = () => asked.map(([, body]) => ((body as SimulateRequest).config!.orders_per_hour as number[]).reduce((a, b) => a + b, 0))
    const orders = () => ordered().at(-1)
    const slider = () => screen.getByRole<HTMLInputElement>('slider')
    const stops = () => screen.queryByText(/^Stops at/)?.textContent
    const { rerender } = render(page(32))
    fireEvent.change(slider(), { target: { value: '10' } })
    await waitFor(() => expect(orders()).toBeCloseTo(50))
    expect([slider().max, stops(), slider().getAttribute('aria-describedby')]).toEqual(['10', undefined, null])
    rerender(page(1000)) // 167 orders of 6: 4 times that is 4,008 dumplings, 5 times 5,010
    await waitFor(() => expect(orders()).toBeCloseTo(4 * 167))
    expect([slider().max, slider().value, slider().getAttribute('aria-valuetext')]).toEqual(['4', '4', '4 times a normal day'])
    expect(stops()).toBe('Stops at 4×: the simulator runs 5,000 dumplings a day at most.')
    expect(document.getElementById(slider().getAttribute('aria-describedby')!)!.textContent).toBe(stops())
    expect(shows()).toBe('Demand: 4× normal, about 668 orders (4,008 dumplings)')
    await new Promise((r) => setTimeout(r, 500)) // longer than the slider takes to settle
    expect(Math.max(...ordered()) * 6).toBeLessThanOrEqual(5000)
    rerender(page(32))
    await waitFor(() => expect(orders()).toBeCloseTo(50))
    expect([slider().max, slider().value, stops()]).toEqual(['10', '10', undefined])
    rerender(page(6000)) // not even a normal day fits: the server says so
    await waitFor(() => expect(orders()).toBeCloseTo(1000))
    expect([slider().max, slider().value, stops()]).toEqual(['1', '1', undefined])
  })
})

/** what the page says about the busiest step */
const says = () => screen.queryByText(/^Busiest step/)?.textContent
/** a day with these steps this busy, the rest hardly */
const busy = (req: SimulateRequest, most: { [s in Station]?: number }): SimulationResult => {
  const d = days(req)
  const stations = Object.fromEntries(d.order.map((s) => [s, d.stations[s] && { ...d.stations[s], utilization: same(most[s] ?? 0.1) }])) as unknown as SimulationResult['stations']
  return { ...d, stations, bottleneck: d.order.filter((s) => stations[s]).sort((x, y) => (most[y] ?? 0) - (most[x] ?? 0))[0] }
}

describe('steamers', () => {
  const input = () => screen.getByRole<HTMLInputElement>('spinbutton', { name: 'Steamers' })
  const type = (value: string) => {
    fireEvent.change(input(), { target: { value } })
    fireEvent.blur(input())
  }

  it('starts on the shop’s own, goes from 1 to 3 by its arrows and back with the reset', async () => {
    const asked = start()
    expect(input().value).toBe('1')
    press('Steamers down')
    expect(input().value).toBe('1')
    expect(screen.queryByRole('button', { name: 'Reset Steamers' })).toBeNull()
    for (const n of ['2', '3', '3']) {
      press('Steamers up')
      expect(input().value).toBe(n)
    }
    await waitFor(() => expect(asked().config).toMatchObject({ steamers: 3 }))
    expect(opened('Steamers my choice')).toBe("Steamers: you changed this. Your shop's own is 1. My choice: made up")
    press('Reset Steamers')
    expect(input().value).toBe('1')
    await waitFor(() => expect(asked().config).not.toHaveProperty('steamers'))
  })

  it('keeps what you type whole and from 1 to 3, so the server never refuses it', async () => {
    const asked = start()
    for (const [typed, kept] of [['2', 2], ['2.4', 2], ['25', 3], ['1.6', 2], ['0', undefined], ['3', 3], ['-4', undefined], ['2', 2], ['', undefined]] as const) {
      type(typed)
      expect(input().value).toBe(String(kept ?? 1))
      await waitFor(() => expect(asked().config!.steamers).toBe(kept))
    }
  })

  it('says what one more costs and where that is from, also when a price is not filled in', () => {
    const line = () => screen.getByText(/^Each extra one/).textContent
    const none = { value: null, unit: 'USD', kind: 'assumed', source: 'made up', note: '' }
    start()
    expect(line()).toBe('Each extra one: $800 to buy (not NSF certified; a certified one costs much more), up to $4.00 a day to run.')
    expect(opened('$800')).toMatch(/^[^:]+: \$800\. My choice: made up$/)
    expect(opened('$4.00 a day')).toMatch(/^[^:]+: \$4\.00 a day\. My choice: made up$/)
    for (const [other, said] of [[{ steamer_price: none }, 'price not filled in, up to $4.00 a day to run'], [{ steamer_energy_per_day: none }, '$800 to buy (not NSF certified; a certified one costs much more), running cost not filled in'],
      [{ steamer_price: none, steamer_energy_per_day: undefined }, 'price not filled in, running cost not filled in']] as const) {
      cleanup()
      start(days, {}, other)
      expect(line()).toBe(`Each extra one: ${said}.`)
    }
  })

  it('counts them among what is behind the steaming bar', async () => {
    start()
    await screen.findByText('Folded stock')
    expect(opened('40% busy')).toMatch(/ A steamer runs 20% of the day on average, but a half-full one counts as half busy\.\n(.+\n){3}Steamers: 1\. My choice: made up$/)
  })
})

describe('the busiest step', () => {
  it('is said under the bars, and from what to what when a change moved it', async () => {
    start((req) => busy(req, req.config?.steamers ? { serve: 0.9 } : { steam: 0.9 }))
    await waitFor(() => expect(says()).toBe('Busiest step: Steaming.')) // the first answer moved nothing
    press('Steamers up')
    await waitFor(() => expect(says()).toBe('Busiest step moved: Steaming → Serving.'))
    expect(rows().at(-1)).toMatch(/^Serving90% busy.*busiest step$/)
    press('Steamers up') // 3 changes nothing after 2
    await waitFor(() => expect(says()).toBe('Busiest step: Serving.'))
    press('Reset Steamers')
    await waitFor(() => expect(says()).toBe('Busiest step moved: Serving → Steaming.'))
  })

  it('moves with any change, and a tie names both', async () => {
    const hint = () => screen.queryByText('Pick Fold to order to see how busy folding gets.')
    start((req) => busy(req, req.fold_ahead ? { steam: 0.9 } : req.mode === 'machine' ? { steam: 0.9 } : { fold: 0.9, steam: req.practice === 'new' ? 0.5 : 0.9 }))
    await waitFor(() => expect(says()).toBe('Busiest step: Steaming.'))
    for (const [name, said] of [['Fold to order', ' moved: Steaming → Folding and Steaming'], ['New folder', ' moved: Folding and Steaming → Folding'], ['Machine', ' moved: Folding → Steaming'], ['Fold ahead', ': Steaming']]) {
      press(name)
      await waitFor(() => expect(says()).toBe(`Busiest step${said}.`))
      expect(!!hint()).toBe(name === 'Fold ahead') // folding has no bar then
    }
  })

  it('moves with the demand', async () => {
    start((req) => busy(req, (req.config!.orders_per_hour as number[])[0] > 10 ? { serve: 0.9 } : { steam: 0.9 }))
    await waitFor(() => expect(says()).toBe('Busiest step: Steaming.'))
    fireEvent.change(screen.getByRole('slider'), { target: { value: '10' } })
    await waitFor(() => expect(says()).toBe('Busiest step moved: Steaming → Serving.'))
  })

  it('says nothing about a move while it waits, and compares with the last answer you saw when you change more meanwhile', async () => {
    const answers: (() => void)[] = []
    let held = false
    start((req) => {
      const d = busy(req, [{ steam: 0.9 }, { fold: 0.9 }, { serve: 0.9 }][Number(req.config?.steamers ?? 1) - 1])
      return held ? new Promise((r) => answers.push(() => r(d))) : d
    })
    press('Fold to order')
    await waitFor(() => expect(says()).toBe('Busiest step: Steaming.'))
    press('Steamers up')
    await waitFor(() => expect(says()).toBe('Busiest step moved: Steaming → Folding.'))
    held = true
    press('Reset Steamers')
    await waitFor(() => expect(says()).toBe('Busiest step: Folding.')) // the answer still on the screen
    press('Steamers up')
    press('Steamers up')
    await waitFor(() => expect(answers.length).toBeGreaterThan(2))
    answers.forEach((answer) => answer())
    await waitFor(() => expect(says()).toBe('Busiest step moved: Folding → Serving.'))
  })

  it('starts again after an error', async () => {
    start((req) => (req.config?.steamers === 2 ? ({ ok: false, error: 'a made-up refusal' } as unknown as SimulationResult) : busy(req, req.config?.steamers ? { serve: 0.9 } : { steam: 0.9 })))
    await waitFor(() => expect(says()).toBe('Busiest step: Steaming.'))
    press('Steamers up')
    await screen.findByRole('alert')
    expect(says()).toBeUndefined()
    press('Steamers up')
    await waitFor(() => expect(says()).toBe('Busiest step: Serving.'))
  })
})
