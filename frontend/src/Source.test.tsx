// @vitest-environment jsdom
// made-up values only
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { Source } from './Source'

const number = () => screen.getByRole('button', { name: '$1.20' })
const note = () => screen.queryByRole('note')

beforeEach(() => {
  render(<><Source tip="a made-up menu; https://example.test/menu.">$1.20</Source><button>elsewhere</button></>)
})
afterEach(cleanup)

it('opens on click, and closes on a second one', async () => {
  expect(note()).toBeNull()
  await userEvent.click(number())
  expect(note()?.textContent).toBe('a made-up menu; https://example.test/menu.')
  await userEvent.click(number())
  expect(note()).toBeNull()
})

it('opens on Enter, from the keyboard alone', async () => {
  await userEvent.tab()
  expect(document.activeElement).toBe(number())
  await userEvent.keyboard('{Enter}')
  expect(note()).not.toBeNull()
})

it('closes on Escape and keeps the focus on the number', async () => {
  await userEvent.click(number())
  await userEvent.tab() // on to the link inside
  expect(document.activeElement).toBe(screen.getByRole('link', { name: 'https://example.test/menu' }))
  await userEvent.keyboard('{Escape}')
  expect(note()).toBeNull()
  expect(document.activeElement).toBe(number())
})

it('closes on a click anywhere else, but not on one inside', async () => {
  await userEvent.click(number())
  await userEvent.click(note()!)
  expect(note()).not.toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'elsewhere' }))
  expect(note()).toBeNull()
})

it('tells a screen reader whether it is open, and what it opened', async () => {
  expect(number().getAttribute('aria-expanded')).toBe('false')
  expect(number().hasAttribute('aria-controls')).toBe(false)
  await userEvent.click(number())
  expect(number().getAttribute('aria-expanded')).toBe('true')
  expect(number().getAttribute('aria-controls')).toBe(note()!.id)
})
