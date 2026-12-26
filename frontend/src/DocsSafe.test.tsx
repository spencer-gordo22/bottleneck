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

const LONG = 'one two three four five six seven eight nine ten eleven twelve'
const cells = (...rows: string[]) => [...doc(['| a long title of a column, with more words in it than any cell that folds up has | b |', '|---|:-:|', ...rows].join('\n')).querySelectorAll('td')]

it('folds a long cell of a table behind its first words, and leaves the rest as they are', () => {
  const [short, long, twelve, empty] = cells(`| no | **one** [two](#a) three four five ${LONG} |`, `| ${LONG} | |`)
  expect(long.querySelector('summary > span')!.innerHTML).toBe('one two three four five…')
  expect(long.querySelector('details')!.innerHTML.split('</summary>')[1]).toBe(`<strong>one</strong> <a href="#a">two</a> three four five ${LONG}`)
  expect([long.align, long.querySelector('details')!.open]).toEqual(['center', false])
  expect([short, twelve, empty].map((c) => c.innerHTML)).toEqual(['no', LONG, ''])
  expect(document.querySelectorAll('details')).toHaveLength(1) // not the title of the column
})

it.each(['<img src=x onerror=alert(1)>', '<script>alert(1)</script>', '</summary></details><b onclick=alert(1)>', '[a](javascript:alert(1))', '&lt;img src=x onerror=alert(1)&gt;'])(
  'shows %s in a long cell as text, folded and open', (text) => {
    const [cell] = cells(`| ${text} ${LONG} | b |`)
    const shown = text.replace('&lt;', '<').replace('&gt;', '>')
    expect(cell.querySelector('summary')!.textContent).toBe(`${`${shown} ${LONG}`.split(' ').slice(0, 5).join(' ')}…`)
    expect(cell.textContent!.endsWith(`…${shown} ${LONG}`)).toBe(true)
    expect([...cell.querySelectorAll('*')].map((e) => e.tagName)).toEqual(['DETAILS', 'SUMMARY', 'SPAN'])
  })
