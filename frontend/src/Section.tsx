// One section of the page: a card with a title that closes and opens what's under it.
import { useContext, useState, type ReactNode } from 'react'
import { Closed } from './closed'
import { Source } from './Source'

/** about = what it's about, behind a question mark. closed, everything in it is only hidden, so nothing typed or running is lost */
export function Section({ id, title, about, children }: { id: string; title: string; about?: string; children: ReactNode }) {
  const own = useState<string[]>([])
  const [closed, setClosed] = useContext(Closed) ?? own // on its own, outside the page, it keeps track itself
  const open = !closed.includes(id)
  return (
    <section id={id} className="card stack">
      <div className="row title">
        <h2>
          <button className="group" aria-expanded={open} aria-controls={`${id}-body`}
            onClick={() => setClosed(open ? [...closed, id] : closed.filter((c) => c !== id))}>
            {title}
          </button>
        </h2>
        {about && <Source label={`About: ${title}`} tip={about}>?</Source>}
      </div>
      <div id={`${id}-body`} className="stack" hidden={!open}>{children}</div>
    </section>
  )
}
