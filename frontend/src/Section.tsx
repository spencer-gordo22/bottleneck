// One section of the page: a card with a title that closes and opens what's under it.
import { useState, type ReactNode } from 'react'
import { Source } from './Source'

/** about = what it's about, behind a question mark. closed, everything in it is only hidden, so nothing typed or running is lost */
export function Section({ id, title, about, children }: { id: string; title: string; about?: string; children: ReactNode }) {
  const [open, setOpen] = useState(true)
  return (
    <section id={id} className="card stack">
      <div className="row title">
        <h2>
          <button className="group" aria-expanded={open} aria-controls={`${id}-body`} onClick={() => setOpen(!open)}>{title}</button>
        </h2>
        {about && <Source label={`About: ${title}`} tip={about}>?</Source>}
      </div>
      <div id={`${id}-body`} className="stack" hidden={!open}>{children}</div>
    </section>
  )
}
