// How work moves through the shop: make your own or buy frozen, then steam and serve either way. Each box opens its object.
import type { ObjectList, ObjectRef, ObjectType } from './types'

/** each stop on the way and the objects at it */
type Stops = [ObjectType, string[]][]
const MAKE: Stops = [['supplier', ['ingredients']], ['ingredient', ['pork', 'flour', 'cabbage', 'other_filling']], ['step', ['dough', 'filling']], ['step', ['fold']]]
const BUY: Stops = [['supplier', ['frozen']]]
const BOTH: Stops = [['step', ['steam']], ['step', ['serve']]]

export function Flow({ lists, onOpen }: { lists: Omit<ObjectList, 'ok'>[]; onOpen: (o: ObjectRef) => void }) {
  const objects = lists.flatMap((l) => l.objects)
  const way = (name: string, title: string, stops: Stops) => (
    <div className={name}>
      <span className="label">{title}</span>
      <ol role="list">{/* safari drops the list from an unnumbered one */}
        {stops.map(([type, ids]) => (
          <li key={ids[0]}>
            <div>
              {objects.filter((o) => o.type === type && ids.includes(o.id)).map((o) => <button key={o.id} onClick={() => onOpen(o)}>{o.name}</button>)}
            </div>
          </li>
        ))}
      </ol>
    </div>
  )
  return (
    <div className="flow" role="group" aria-label="How work flows through the shop">
      <div>
        {way('make', 'Make your own', MAKE)}
        {way('buy', 'Or buy frozen', BUY)}
        {way('both', 'Then, either way', BOTH)}
      </div>
    </div>
  )
}
