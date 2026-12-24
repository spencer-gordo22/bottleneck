// A number you can open to see where it comes from, without hovering.
import { useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'

const EDGE = 8 // px kept free at the sides of the screen

/** links in a source can be followed; the rest is plain text */
const linked = (tip: string) =>
  tip.split(/(https?:\/\/[^\s;]*[^\s;.,)])/).map((part, i) => (i % 2 ? <a key={i} href={part}>{part}</a> : part))

/** click, tap or Enter opens it. Escape, a click elsewhere, scrolling away or a second click closes it */
export function Source({ children, tip, label }: { children: ReactNode; tip: string; /** read out when the text alone isn't enough */ label?: string }) {
  const [open, setOpen] = useState(false)
  const id = useId()
  const wrap = useRef<HTMLSpanElement>(null)
  const pop = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    if (!open || !wrap.current || !pop.current) return
    // under the number, or over it when there's no room below
    const [number, box] = [wrap.current.getBoundingClientRect(), pop.current.getBoundingClientRect()]
    const { clientWidth, clientHeight } = document.documentElement
    const under = number.bottom + EDGE
    pop.current.style.left = `${Math.max(EDGE, Math.min(number.left, clientWidth - box.width - EDGE))}px`
    pop.current.style.top = `${under + box.height + EDGE <= clientHeight ? under : Math.max(EDGE, number.top - box.height - EDGE)}px`

    const away = (e: Event) => !wrap.current?.contains(e.target as Node) && setOpen(false)
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation() // closes this, not the side panel behind it
      setOpen(false)
      wrap.current?.querySelector('button')?.focus()
    }
    const leaves = ['pointerdown', 'focusin', 'scroll'] as const
    leaves.forEach((name) => document.addEventListener(name, away, true))
    document.addEventListener('keydown', escape, true)
    return () => {
      leaves.forEach((name) => document.removeEventListener(name, away, true))
      document.removeEventListener('keydown', escape, true)
    }
  }, [open])

  return (
    <span ref={wrap}>
      <button type="button" className="source-of" aria-label={label} aria-expanded={open} aria-controls={open ? id : undefined}
        title={open ? undefined : tip} onClick={() => setOpen(!open)}>
        {children}
      </button>
      {open && <span ref={pop} id={id} role="note" className="popover">{linked(tip)}</span>}
    </span>
  )
}

/** a section's title, with what it's about behind a question mark */
export const Title = ({ children, about }: { children: string; about: string }) => (
  <div className="row title">
    <h2>{children}</h2>
    <Source label={`About: ${children}`} tip={about}>?</Source>
  </div>
)
