// @vitest-environment jsdom
// made-up values only
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { Section } from './Section'

beforeEach(() => void render(<Section id="made-up" title="A made-up section" about="what it is"><input /></Section>))
afterEach(cleanup)

const title = () => screen.getByRole('button', { name: 'A made-up section' })
/** the box inside, when it can be seen and reached */
const box = () => screen.queryByRole('textbox')

it('starts open, and its title is a heading that says what it opens', () => {
  expect(screen.getByRole('heading', { name: 'A made-up section' }).contains(title())).toBe(true)
  expect(title().getAttribute('aria-expanded')).toBe('true')
  expect(document.getElementById(title().getAttribute('aria-controls')!)!.contains(box())).toBe(true)
})

it.each([
  ['a click', () => userEvent.click(title())],
  ['Enter', () => userEvent.keyboard('{Enter}')],
  ['Space', () => userEvent.keyboard(' ')],
])('closes and opens on %s, and keeps what you typed', async (_, press) => {
  await userEvent.type(box()!, 'half a reason')
  title().focus()
  await press()
  expect([title().getAttribute('aria-expanded'), box()]).toEqual(['false', null])
  screen.getByRole('button', { name: 'About: A made-up section' }) // still there to ask
  await press()
  expect(title().getAttribute('aria-expanded')).toBe('true')
  expect(box()).toHaveProperty('value', 'half a reason')
})
