// renders to plain html with react-dom/server: no browser or extra test library
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ActionButtons } from './Decisions'
import type { Role } from './types'

/** each button's label -> the hover text on its wrapper, or null when it can be pressed */
function buttons(role: Role | null): Record<string, string | null> {
  const html = renderToStaticMarkup(<ActionButtons role={role} onPick={() => {}} />)
  const out: Record<string, string | null> = {}
  for (const m of html.matchAll(/<span(?: title="([^"]*)")?><button([^>]*)>([^<]+)<\/button><\/span>/g)) {
    expect(m[2].includes('disabled') === (m[1] !== undefined)).toBe(true) // greyed out exactly when it has a reason
    out[m[3]] = m[1] ?? null
  }
  return out
}

describe('ActionButtons', () => {
  it('lets the owner do everything', () => {
    expect(Object.values(buttons('owner')).every((why) => why === null)).toBe(true)
  })

  it('greys out owner-only actions for the kitchen manager, with the reason on hover', () => {
    const b = buttons('kitchen_manager')
    expect(b['Buy a folding machine']).toBe('Only the owner can do this.')
    expect(b['Switch to making']).toBe('Only the owner can do this.')
    expect(b['Order supplies']).toBeNull()
    expect(b['Change the recipe']).toBeNull()
  })

  it('leaves the prep cook only suggesting', () => {
    const b = buttons('prep_cook')
    expect(Object.entries(b).filter(([, why]) => why === null).map(([label]) => label)).toEqual(['Suggest a change to the owner'])
    expect(b['Order supplies']).toBe('Only the owner or kitchen manager can do this.')
  })

  it('asks you to pick a role first', () => {
    expect(Object.values(buttons(null)).every((why) => why === 'Pick who you are in the sidebar first.')).toBe(true)
    expect(Object.keys(buttons(null))).toHaveLength(7)
  })
})
