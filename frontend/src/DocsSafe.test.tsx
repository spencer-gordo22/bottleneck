// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { DocPage } from './Docs'

beforeEach(() => vi.stubGlobal('scrollTo', () => {}))
afterEach(() => (cleanup(), vi.unstubAllGlobals()))
const doc = (text: string) => render(<DocPage text={text} />).container.querySelector('.doc')!

it.each([
  '<script>alert(1)</script>',
  '<img src=x onerror=alert(1)>',
  'a <b onclick="alert(1)">word</b>',
  'a <pre> <img src=x onerror=alert(1) //', // after <pre> marked passes text on as it is
  '[a](javascript:alert(1))',
  '[a](javascript&colon;alert(1))', // a browser reads this as javascript:
  '[a](java&#115;cript:alert(1))',
  '![a](data:image/svg+xml,x)',
  '<javascript:alert(1)>',
])('shows %s as the text it is', (text) => {
  const page = doc(text)
  expect(page.textContent!.trim()).toBe(text)
  expect(page.querySelectorAll(':not(p)')).toHaveLength(0)
})

it.each(['https://a.test/?a=1', 'mailto:a@b.test', '#writeup', '/favicon.svg', 'docs/a.md#b'])('still links to %s', (href) => {
  expect(doc(`[a](${href})`).querySelector('a')!.getAttribute('href')).toBe(href)
  expect(doc(`![a](${href})`).querySelector('img')!.getAttribute('src')).toBe(href)
})
