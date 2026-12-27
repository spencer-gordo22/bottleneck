// The ontology: everything in the shop as cards, by group and kind. A card opens a side panel with its numbers and where each
// comes from, what it is linked to, the decisions that changed it, and what you can do to it.
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { getObject, getObjectTypes } from './api'
import { when } from './DecisionLog'
import { Flow } from './Flow'
import { money, whole } from './format'
import { ActionForm, WhatChanged, WhyGrey, type Pick } from './Decisions'
import type { ShockPercents } from './shocks'
import type { ActionResult, Assumptions, Config, Decision, Ingredient, ObjectDetail, ObjectLink, ObjectList, ObjectRef, Role } from './types'
import { Section } from './Section'
import { linked, Source } from './Source'
import { Loading, Problem } from './ui'
import { useLoad } from './useLoad'
import { ACTIONS, already, blockedReason, GROUPS, KINDS, LINKS, nameOf, plain, propLabel, propValue, ROLES, STATUS, TYPES, what, whereFrom, type Now } from './words'

type Shared = { role: Role | null; now: Now; shocks: ShockPercents; config: Config; assumptions: Assumptions; log: Decision[]; onChanged: () => void }

function ObjectCards({ objects, log, onOpen }: { objects: ObjectRef[]; log: Decision[]; onOpen: (o: ObjectRef) => void }) {
  return (
    <div className="obj-cards">
      {objects.map((o) => (
        <button key={o.id} className="obj-card" onClick={() => onOpen(o)}>
          {nameOf(o, log)}
        </button>
      ))}
    </div>
  )
}

/** a button for each group, side by side; the ones you press show their kinds of object below */
export function Groups({ lists, log, onOpen }: { lists: Omit<ObjectList, 'ok'>[]; log: Decision[]; onOpen: (o: ObjectRef) => void }) {
  const [open, setOpen] = useState<string[]>([])
  const groups = GROUPS.map(([name, types]) => ({ name, kinds: types.flatMap((t) => lists.filter((l) => l.type === t)) }))
  return (
    <>
      <div className="row">
        {groups.map(({ name, kinds }) => (
          <button key={name} className="group" aria-expanded={open.includes(name)}
            onClick={() => setOpen(open.includes(name) ? open.filter((n) => n !== name) : [...open, name])}>
            {name} ({kinds.flatMap((l) => l.objects).length})
          </button>
        ))}
      </div>
      {groups.filter(({ name }) => open.includes(name)).map(({ name, kinds }) => (
        <div key={name} className="stack">
          <h3>{name}</h3>
          {kinds.map((l) => (
            <div key={l.type}>
              <span className="label">{TYPES[l.type]} ({l.objects.length})</span>
              <ObjectCards objects={l.objects} log={log} onOpen={onOpen} />
            </div>
          ))}
        </div>
      ))}
    </>
  )
}

function Chip({ link, back, log, onOpen }: { link: ObjectLink; back: boolean; log: Decision[]; onOpen: (o: ObjectRef) => void }) {
  // grams live on the link, so where they come from shows here
  const words = `${LINKS[link.link_name][back ? 1 : 0]} `
  if (link.type === 'type' || link.name === null) {
    // an action can change a kind of object, which has no panel of its own
    return <span className="tag">{words}{TYPES[link.id as keyof typeof TYPES].toLowerCase()}</span>
  }
  const target = { type: link.type, id: link.id, name: link.name }
  const chip = <button className="chip" onClick={() => onOpen(target)}>{words}<strong>{nameOf(target, log)}</strong></button>
  if (link.link_name !== 'requires') return chip
  return <span>{chip} <Source tip={whereFrom(link.properties as { kind: string; source: string })}>{String(link.properties.grams)} g</Source></span>
}

/** what pressing an action on this object should start with */
function pickFor(d: ObjectDetail, action: Pick['action']): Pick {
  if (action === 'switch_mode') return { action, to: d.id === 'frozen' ? 'buy' : 'make' }
  if (action === 'order_supplies') return { action, ingredient: d.id as Ingredient }
  return { action }
}

/** children (the open form) sit right under the buttons, where they can be seen */
export function ObjectPanel({ d, log, role, now, onOpen, onAct, children }: {
  d: ObjectDetail; log: Decision[]; role: Role | null; now: Now; onOpen: (o: ObjectRef) => void; onAct: (p: Pick) => void; children?: ReactNode
}) {
  const links = [...d.links_out.map((l) => [l, false] as const), ...d.links_in.map((l) => [l, true] as const)]
  const buttons = d.actions.map(({ action }) => ({
    // not the server's own allowed: d can still be the last role's, when this one's didn't load
    action, why: blockedReason(action, role) ?? already(action, pickFor(d, action).to, now),
    label: action === 'switch_mode' ? (d.id === 'frozen' ? 'Switch to buying' : 'Switch to making') : ACTIONS[action],
  }))
  const decision = d.type === 'decision' ? log.find((x) => String(x.id) === d.id) : undefined
  const then = decision?.expected_json
  const suggested = decision?.action === 'propose_change' // its costs are with the change, but its config is the shop without it
  return (
    <div className="stack">
      <div>
        <span className="label">{TYPES[d.type]}</span>
        <h2>{nameOf(d, log)}</h2>
      </div>
      {d.order && (
        <div className="row" role="group" aria-label="The order work moves through the stations">
          {d.order.map((s, i) => (
            <Fragment key={s.id}>
              {i > 0 && <span aria-hidden="true">→</span>}
              {s.id === d.id ? <strong aria-current="true">{s.name}</strong> : <button className="chip" onClick={() => onOpen(s)}>{s.name}</button>}
            </Fragment>
          ))}
        </div>
      )}
      {decision && (
        <p>
          {what(decision)}
          {decision.proposal_status && ` · ${STATUS[decision.proposal_status]}`}
          <br />
          <span className="muted">{ROLES[decision.role]}, {when(decision.at)}: “{decision.reason}”</span>
          {then?.status === 'computed' && (
            <>
              <br />
              <span className="muted">
                A dumpling {suggested ? 'with this change, worked out when it was suggested' : 'then'}, at {whole(then.qty_per_day)} a day before any price shocks: {money(then.make_per_dumpling)} to make by {suggested && decision.inputs_json.action === 'buy_machine' ? 'machine' : decision.config_json.labor_mode ?? 'hand'}{then.buy_per_dumpling !== null && `, ${money(then.buy_per_dumpling)} to buy`}.
              </span>
            </>
          )}
        </p>
      )}

      {buttons.length > 0 && (
        <div className="row">
          {buttons.map(({ action, label, why }) => (
            <span key={action} title={why ?? undefined}>
              <button disabled={why !== null} onClick={() => onAct(pickFor(d, action))}>
                {label}
              </button>
            </span>
          ))}
          <WhyGrey buttons={buttons} />
        </div>
      )}
      {children}

      {d.type === 'machine' && <p className="muted">Its price, speed and years of use are on the Fold station, which had them before there was a machine.</p>}

      {d.properties.length > 0 && <div>
        <span className="label">{d.type === 'action' || d.type === 'step' ? 'How it works' : 'Numbers'}</span>
        <dl className="props">
          {d.properties.map((p) => (
            <div key={p.key}>
              <dt>
                {propLabel(p.key)} <span className={`tag kind-${p.kind}`}>{KINDS[p.kind]}</span>
              </dt>
              <dd>
                <strong>{propValue(p)}</strong>
                <span className="muted source">{linked(plain(p.source))}</span>
              </dd>
            </div>
          ))}
        </dl>
      </div>}

      <div>
        <span className="label">Linked to</span>
        {links.length === 0 ? <p className="muted">Nothing.{d.type === 'price_series' && " Your shop doesn't use this price."}</p> : (
          <div className="row">
            {links.map(([l, back]) => <Chip key={`${back}-${l.link_name}-${l.type}-${l.id}`} link={l} back={back} log={log} onOpen={onOpen} />)}
          </div>
        )}
      </div>

      {/* no decision changes these */}
      {!['decision', 'action', 'step', 'material'].includes(d.type) && <div>
        <span className="label">Decisions about it</span>
        {d.history.length === 0 ? <p className="muted">None yet.</p> : (
          <ul className="history">
            {d.history.map((h) => (
              <li key={`${h.id}-${h.link_name}`}>
                <strong>#{h.id} {ACTIONS[h.action]}</strong> · {ROLES[h.role]} · <span className="muted">“{h.reason}”</span>
              </li>
            ))}
          </ul>
        )}
      </div>}
    </div>
  )
}

function Panel({ target, version, done, setDone, onOpen, onClose, ...shared }: Shared & {
  target: ObjectRef; version: number; done: ActionResult | null; setDone: (r: ActionResult | null) => void
  onOpen: (o: ObjectRef) => void; onClose: () => void
}) {
  const { role } = shared
  const d = useLoad(() => getObject(target.type, target.id, role ?? undefined), JSON.stringify([target, role, version]), true)
  const [pick, setPick] = useState<Pick | null>(null)
  const panel = useRef<HTMLElement>(null)
  useEffect(() => panel.current?.focus(), []) // keyboard and screen-reader users land in the panel, also after a chip
  useEffect(() => {
    // from anywhere: tabbing can leave the panel while it covers the page
    const escape = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', escape)
    return () => document.removeEventListener('keydown', escape)
  })
  return (
    <aside ref={panel} tabIndex={-1} className="panel stack" aria-label={target.name}>
      <div className="row panel-top">
        <button onClick={onClose}>Close</button>
      </div>
      {d.error && <Problem what={`load ${target.name}`} error={d.error} />}
      {!d.data && d.loading && <Loading what={target.name} />}
      {d.data && (
        <ObjectPanel d={d.data} log={shared.log} role={role} now={shared.now} onOpen={onOpen} onAct={(p) => (setPick(p), setDone(null))}>
          {done && <WhatChanged r={done} assumptions={shared.assumptions} onOpen={onOpen} />}
          {pick && role && blockedReason(pick.action, role) === null && (
            <ActionForm
              key={`${pick.action}-${role}`}
              pick={pick}
              role={role}
              shocks={shared.shocks}
              config={shared.config}
              assumptions={shared.assumptions}
              onRefused={shared.onChanged}
              onCancel={() => setPick(null)}
              onDone={(r) => (setPick(null), setDone(r), shared.onChanged())}
            />
          )}
        </ObjectPanel>
      )}
    </aside>
  )
}

export function Shop({ version, open, onOpen, onClose, ...shared }: Shared & {
  version: number; open: ObjectRef | null; onOpen: (o: ObjectRef) => void; onClose: () => void
}) {
  const lists = useLoad(async () => (await getObjectTypes()).types, String(version), true)
  const [done, setDone] = useState<ActionResult | null>(null) // kept here so it stays while its chips open other objects
  const fresh = (o: ObjectRef) => (setDone(null), onOpen(o))
  return (
    <>
      <Section id="shop" title="Ontology"
        about="Every number belongs to an object. Open one to see its links, where each number comes from, and the decisions that changed it.">
      {lists.error && <Problem what="load your shop" error={lists.error} />}
      {!lists.data && lists.loading && <Loading what="your shop" />}
      {lists.data && <Flow lists={lists.data} onOpen={fresh} />}
      {lists.data && <Groups lists={lists.data} log={shared.log} onOpen={fresh} />}
      </Section>
      {/* outside the section: chips all over the page open it, also while the ontology is closed */}
      {open && (
        <Panel key={`${open.type}/${open.id}`} target={open} version={version} done={done} setDone={setDone} onOpen={onOpen}
          onClose={() => (setDone(null), onClose())} {...shared} />
      )}
    </>
  )
}
