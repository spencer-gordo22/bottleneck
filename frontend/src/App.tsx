// One page: what you can change, the cheapest plan and what a dumpling costs, then the details.
import { useRef, useState, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'
import predictions from '../../predictions.md?raw'
import writeup from '../../WRITEUP.md?raw'
import { getAssumptions, getCompetitors, getDecisions, getSummary, optimize } from './api'
import { ApplyPlan, type Run } from './ApplyPlan'
import { AssumptionList } from './AssumptionList'
import { Closed } from './closed'
import { Decisions } from './Decisions'
import { Costs } from './Costs'
import { DocPage } from './Docs'
import { Summary } from './Summary'
import { History } from './History'
import { InputsPanel } from './InputsPanel'
import { Kitchen } from './Kitchen'
import { MakeOrBuy } from './MakeOrBuy'
import { Market } from './Market'
import { planRequest, usable, type Typed } from './plan'
import { Setup } from './Setup'
import { Shop } from './Shop'
import { StepTimes } from './StepTimes'
import { onStartOver, sessionId, sessionNotice, startOver } from './session'
import { NO_SHOCKS, type ShockPercents } from './shocks'
import type { Config, Decision, ObjectRef, Role } from './types'
import { Loading, More, Problem } from './ui'
import { useLoad, useSettled } from './useLoad'
import { WhatIf } from './WhatIf'
import { origin, ROLES, weights } from './words'

const SECTIONS = [
  ['costs', 'Cost'],
  ['time', 'Time'],
  ['setup', 'Setup cost'],
  ['shop', 'Ontology'],
  ['kitchen', 'Slowest step'],
  ['history', 'Past prices'],
  ['market', 'LA prices'],
  ['decisions', 'Decisions'],
] as const
const EVERY = ['inputs', 'summary', ...SECTIONS.map(([id]) => id)]
const DETAILS = EVERY.slice(3) // under the inputs, the summary and the costs. they start closed on a phone

/** the address of each markdown file's page */
const PAGES: Record<string, string> = { '#writeup': writeup, '#predictions': predictions }
const onHash = (changed: () => void) => {
  window.addEventListener('hashchange', changed)
  return () => window.removeEventListener('hashchange', changed)
}
const getHash = () => location.hash

/** the shop as the decision log left it: every change, oldest first (the server does the same) */
const shopState = (log: Decision[]): Config =>
  Object.assign({}, ...[...log].reverse().map((d) => d.changes_json)) as Config

/** a reset you didn't ask for puts the focus on why: it's read out, and a space you were typing doesn't press Start over */
const focus = (el: HTMLElement | null) => el?.focus()

/** the page for one copy of the shop. starting over makes a new one of these, so nothing of the old shop is left on it */
function Page({ role, setRole, restarted }: { role: Role | null; setRole: (r: Role) => void; restarted: boolean }) {
  const [shocks, setShocks] = useState<ShockPercents>(NO_SHOCKS) // shared with respond to the price change
  const [version, setVersion] = useState(0) // bumped after each action so everything reloads
  const changed = () => setVersion((v) => v + 1)
  const [open, setOpen] = useState<ObjectRef | null>(null) // the object in the side panel
  const opener = useRef<Element | null>(null) // the card or chip that opened the panel gets the focus back
  /** a wide page gets narrower beside the panel, so what is above grows taller: el stays where it was on the screen */
  const setPanel = (o: ObjectRef | null, el: Element | null) => {
    const top = () => el?.getBoundingClientRect().top ?? 0
    const was = top()
    flushSync(() => setOpen(o))
    const moved = top() - was
    if (moved) window.scrollBy(0, moved)
  }
  const show = (o: ObjectRef) => {
    if (!document.activeElement?.closest('.panel')) opener.current = document.activeElement
    setPanel(o, opener.current)
  }
  const hide = () => {
    const el = opener.current as HTMLElement | null // nothing hidden can take the focus: then it goes to the title that shows it
    const to = el?.closest('[hidden]') ? el.closest('section')!.querySelector<HTMLElement>('h2 button') : el
    setPanel(null, to)
    to?.focus()
  }
  const page = useLoad(() => Promise.all([getSummary(), getAssumptions(), getDecisions(), getCompetitors()]), String(version), true)
  const [typed, setTyped] = useState<Typed>({}) // the numbers changed to try something out
  const saved = page.data && shopState(page.data[2]).menu_price_per_dumpling
  const [seen, setSeen] = useState(saved)
  if (saved !== seen) {
    setSeen(saved)
    setTyped({ ...typed, menu_price_per_dumpling: undefined }) // a price you save replaces the one you were trying
  }
  const asked = useSettled(typed)
  const shocked = useSettled(shocks) // one set of price changes for the 16-week chart and the cheapest plan
  const decisions = page.data?.[2].length ?? 0 // the plan is only asked for again once the shop did change: one that got lost would take it off the page
  const plan = useLoad(() => optimize(planRequest(asked, shocked)), JSON.stringify([asked, shocked, decisions]))
  const [run, setRun] = useState<Run>({ busy: false, done: null, error: null }) // here, so a plan that fails to load halfway doesn't lose it
  const closing = useState<string[]>(() => (globalThis.innerWidth < 640 ? DETAILS : [])) // the closed sections
  const [closed, setClosed] = closing
  const doc = PAGES[useSyncExternalStore(onHash, getHash, getHash)]
  if (doc !== undefined) return <DocPage text={doc} />
  const goTo = (id: string) => {
    flushSync(() => setClosed(closed.filter((c) => c !== id))) // open before the scroll starts, or the page can be too short to get there
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="who">
          <span className="label">Who are you?</span>
          <select aria-label="Who are you?" value={role ?? ''} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="" disabled>
              Pick your role
            </option>
            {Object.entries(ROLES).map(([r, name]) => (
              <option key={r} value={r}>
                {name}
              </option>
            ))}
          </select>
          <button autoFocus={restarted && !sessionNotice()} onClick={() => startOver()}>Start over</button>
          <small className="muted" tabIndex={-1} ref={sessionNotice() ? focus : undefined}>
            {sessionNotice() ?? 'Your own copy, until you reload. Changes only affect you.'}
          </small>
        </div>
        <div className="collapse">
          <button onClick={() => setClosed(closed.length ? [] : EVERY)}>{closed.length ? 'Expand all' : 'Collapse all'}</button>
        </div>
        <nav aria-label="Sections">
          {SECTIONS.map(([id, name]) => (
            <button key={id} onClick={() => goTo(id)}>
              {name}
            </button>
          ))}
        </nav>
        <div>
          <span className="label">Colors</span>
          <div className="row">
            <span className="tag make">Making your own</span>
            <span className="tag buy">Buying</span>
          </div>
        </div>
        <nav aria-label="Background">
          <a href="#writeup">Writeup</a>
          <a href="#predictions">Predictions</a>
          <a href="https://github.com/spencer-gordo22/bottleneck">Code on GitHub</a>
        </nav>
      </aside>

      <main className="main">
        <h1>Dumpling shop efficiency</h1>
        {page.error && (
          <div>
            <Problem what="load the shop" error={page.error} />
            <button onClick={changed}>Try again</button>
          </div>
        )}
        {!page.data && page.loading && <Loading what="your shop" />}
        {page.data &&
          (() => {
            const [summary, assumptions, log, competitors] = page.data
            const config = shopState(log)
            const tried = usable(asked)
            const { qty_per_day, menu_price_per_dumpling, ...settings } = tried
            const trying = { ...config, ...settings } // what the sections below work out costs and days with
            const from = (key: string) => origin(key, assumptions, config, key in tried)
            const qty = qty_per_day ?? ((config.qty_per_day ?? assumptions.qty_per_day?.value ?? null) as number | null)
            const price = menu_price_per_dumpling ?? competitors.menu_price
            return (
              <Closed value={closing}>
                <InputsPanel plan={plan.data} error={plan.error} typed={typed} onType={setTyped} shocks={shocks} onShocks={setShocks} assumptions={assumptions} config={config} from={from}>
                  <AssumptionList assumptions={assumptions} now={{ ...config, ...tried }} from={from} />
                </InputsPanel>
                <Summary plan={plan} assumptions={assumptions} config={trying} from={from} competitors={competitors}>
                  {plan.data && (
                    <ApplyPlan plan={plan.data} summary={summary} role={role} assumptions={assumptions} run={run} onRun={setRun} onChanged={changed} onOpen={show}
                      waiting={page.loading || plan.loading || asked !== typed || shocked !== shocks} />
                  )}
                </Summary>
                <Costs plan={plan.data} grams={weights(config, assumptions)} source={from}>
                  <More title="Fixed costs (Potter ch. 4)">
                    <MakeOrBuy config={trying} qty={qty} price={price} shocks={shocked} assumptions={assumptions} />
                  </More>
                </Costs>
                <StepTimes config={trying} assumptions={assumptions} qty={qty} source={from} />
                <Setup plan={plan.data} assumptions={assumptions} config={trying} from={from} />
                <Shop
                  open={open}
                  onOpen={show}
                  onClose={hide}
                  version={version}
                  role={role}
                  now={summary}
                  shocks={shocks}
                  config={config}
                  assumptions={assumptions}
                  log={log}
                  onChanged={changed}
                />
                <Kitchen config={trying} qty={qty} source={from} assumptions={assumptions} laborMode={summary.labor_mode}
                  steamers={typed.steamers} onSteamers={(steamers) => setTyped({ ...typed, steamers })} />
                <History shocks={shocks}>
                  <More title="Price changes (Potter ch. 1)">
                    <WhatIf plan={plan.data} shocks={shocked} config={trying} qty={qty} assumptions={assumptions} />
                  </More>
                </History>
                <Market data={competitors} price={price} from={from('menu_price_per_dumpling')} />
                <Decisions
                  onOpen={show}
                  role={role}
                  now={summary}
                  shocks={shocks}
                  config={config}
                  assumptions={assumptions}
                  log={log}
                  onChanged={changed}
                />
              </Closed>
            )
          })()}
      </main>
    </div>
  )
}

export default function App() {
  const [role, setRole] = useState<Role | null>(null)
  const [first] = useState(sessionId)
  const id = useSyncExternalStore(onStartOver, sessionId, sessionId)
  return <Page key={id} role={role} setRole={setRole} restarted={id !== first} />
}
