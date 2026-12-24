// "Your shop": everything in the shop as cards by kind. A card opens a side panel with its numbers and where each
// comes from, what it is linked to, the decisions that changed it, and what you can do to it.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { getObject, getObjects, getObjectTypes } from './api'
import { ActionForm, type Pick } from './Decisions'
import type { ShockPercents } from './shocks'
import type { Assumptions, Config, Ingredient, ObjectDetail, ObjectLink, ObjectList, ObjectRef, Role } from './types'
import { Loading, Problem } from './ui'
import { useLoad } from './useLoad'
import { ACTIONS, blockedReason, KINDS, LINKS, plain, propLabel, propValue, ROLES, TYPES } from './words'

type Shared = { role: Role | null; shocks: ShockPercents; config: Config; assumptions: Assumptions; onChanged: () => void }

export function ObjectCards({ lists, onOpen }: { lists: ObjectList[]; onOpen: (o: ObjectRef) => void }) {
  return (
    <div className="stack">
      {lists.map((l) => (
        <div key={l.type}>
          <span className="label">{TYPES[l.type]}</span>
          <div className="obj-cards">
            {l.objects.map((o) => (
              <button key={o.id} className="obj-card" onClick={() => onOpen(o)}>
                {o.name}
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

function Chip({ link, back, onOpen }: { link: ObjectLink; back: boolean; onOpen: (o: ObjectRef) => void }) {
  const grams = link.link_name === 'uses' ? ` (${String(link.properties.grams)} g)` : ''
  const words = `${LINKS[link.link_name][back ? 1 : 0]} `
  if (link.type === 'action' || link.name === null) {
    // a role's can_do points at an action, which has no panel of its own
    return <span className="tag">{words}{link.type === 'action' ? ACTIONS[link.id as keyof typeof ACTIONS].toLowerCase() : link.id}</span>
  }
  const target = { type: link.type, id: link.id, name: link.name }
  // grams live on the link, so their source shows on hover here
  const tip = link.link_name === 'uses' ? `${KINDS[link.properties.kind as keyof typeof KINDS]}: ${plain(String(link.properties.source))}` : undefined
  return (
    <button className="chip" title={tip} onClick={() => onOpen(target)}>
      {words}
      <strong>{link.name}</strong>
      {grams}
    </button>
  )
}

/** what pressing an action on this object should start with */
function pickFor(d: ObjectDetail, action: Pick['action']): Pick {
  if (action === 'switch_mode') return { action, to: d.id === 'frozen' ? 'buy' : 'make' }
  if (action === 'order_supplies') return { action, ingredient: d.id as Ingredient }
  return { action }
}

/** children (the open form) sit right under the buttons, where they can be seen */
export function ObjectPanel({ d, role, onOpen, onAct, children }: {
  d: ObjectDetail; role: Role | null; onOpen: (o: ObjectRef) => void; onAct: (p: Pick) => void; children?: ReactNode
}) {
  const links = [...d.links_out.map((l) => [l, false] as const), ...d.links_in.map((l) => [l, true] as const)]
  return (
    <div className="stack">
      <div>
        <span className="label">{TYPES[d.type]}</span>
        <h2>{d.name}</h2>
      </div>

      {d.actions.length > 0 && (
        <div className="row">
          {d.actions.map((a) => {
            const why = a.allowed ? null : blockedReason(a.action, role)
            return (
              <span key={a.action} title={why ?? undefined}>
                <button disabled={why !== null} onClick={() => onAct(pickFor(d, a.action))}>
                  {a.action === 'switch_mode' ? (d.id === 'frozen' ? 'Switch to buying' : 'Switch to making') : ACTIONS[a.action]}
                </button>
              </span>
            )
          })}
        </div>
      )}
      {children}

      <div>
        <span className="label">Numbers</span>
        {d.properties.length === 0 && <p className="muted">No numbers of its own.</p>}
        <dl className="props">
          {d.properties.map((p) => (
            <div key={p.key}>
              <dt>
                {propLabel(p.key)} <span className={`tag kind-${p.kind}`}>{KINDS[p.kind]}</span>
              </dt>
              <dd>
                <strong>{propValue(p)}</strong>
                <span className="muted source">{plain(p.source)}</span>
              </dd>
            </div>
          ))}
        </dl>
      </div>

      <div>
        <span className="label">Linked to</span>
        {links.length === 0 ? <p className="muted">Nothing.</p> : (
          <div className="row">
            {links.map(([l, back]) => <Chip key={`${back}-${l.link_name}-${l.type}-${l.id}`} link={l} back={back} onOpen={onOpen} />)}
          </div>
        )}
      </div>

      <div>
        <span className="label">Decisions that changed it</span>
        {d.history.length === 0 ? <p className="muted">None yet.</p> : (
          <ul className="history">
            {d.history.map((h) => (
              <li key={`${h.id}-${h.link_name}`}>
                <strong>#{h.id} {ACTIONS[h.action]}</strong> · {ROLES[h.role]} · <span className="muted">“{h.reason}”</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

function Panel({ target, version, onOpen, onClose, ...shared }: Shared & {
  target: ObjectRef; version: number; onOpen: (o: ObjectRef) => void; onClose: () => void
}) {
  const { role } = shared
  const d = useLoad(() => getObject(target.type, target.id, role ?? undefined), JSON.stringify([target, role, version]))
  const [pick, setPick] = useState<Pick | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const panel = useRef<HTMLElement>(null)
  useEffect(() => panel.current?.focus(), []) // keyboard and screen-reader users land in the panel, also after a chip
  return (
    <aside ref={panel} tabIndex={-1} className="panel stack" aria-label={target.name}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}>
      <div className="row panel-top">
        <button onClick={onClose}>Close</button>
      </div>
      {d.error && <Problem what={`load ${target.name}`} error={d.error} />}
      {!d.data && d.loading && <Loading what={target.name} />}
      {d.data && (
        <ObjectPanel d={d.data} role={role} onOpen={onOpen} onAct={(p) => (setPick(p), setDone(null))}>
          {done && <p role="status">{done}</p>}
          {pick && role && blockedReason(pick.action, role) === null && (
            <ActionForm
              key={`${pick.action}-${role}`}
              pick={pick}
              role={role}
              shocks={shared.shocks}
              config={shared.config}
              assumptions={shared.assumptions}
              onCancel={() => setPick(null)}
              onDone={(m) => (setPick(null), setDone(m), shared.onChanged())}
            />
          )}
        </ObjectPanel>
      )}
    </aside>
  )
}

export function Shop({ version, ...shared }: Shared & { version: number }) {
  const lists = useLoad(
    async () => Promise.all((await getObjectTypes()).types.map((t) => getObjects(t.type))),
    String(version),
  )
  const [open, setOpen] = useState<ObjectRef | null>(null)
  const card = useRef<Element | null>(null) // the card that opened the panel gets the focus back
  return (
    <section id="shop" className="card stack">
      <span className="label">Your shop</span>
      <h2>Everything in the shop, and where each number comes from</h2>
      {lists.error && <Problem what="load your shop" error={lists.error} />}
      {!lists.data && lists.loading && <Loading what="your shop" />}
      {lists.data && <ObjectCards lists={lists.data} onOpen={(o) => ((card.current = document.activeElement), setOpen(o))} />}
      {open && (
        <Panel key={`${open.type}/${open.id}`} target={open} version={version} onOpen={setOpen}
          onClose={() => (setOpen(null), (card.current as HTMLElement | null)?.focus())} {...shared} />
      )}
    </section>
  )
}
