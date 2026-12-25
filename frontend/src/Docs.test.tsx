// the real files. renders to plain html with react-dom/server: no browser or extra test library
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import predictions from '../../predictions.md?raw'
import writeup from '../../WRITEUP.md?raw'
import App from './App'

afterEach(() => vi.unstubAllGlobals())
const at = (hash: string) => (vi.stubGlobal('location', { hash }), renderToStaticMarkup(<App />))

it.each([['#writeup', writeup], ['#predictions', predictions]])('opens %s as a page with a way back', (hash, file) => {
  const html = at(hash)
  expect(html).toContain('<a class="back" href="#">← Back to the shop</a>')
  for (const [tag, line] of [['<h1>', /^# /gm], ['<h2>', /^## /gm]] as const) // every heading in the file is there
    expect(html.split(tag)).toHaveLength((file.match(line)?.length ?? 0) + 1)
  expect(html).not.toContain('Who are you?')
})

it('has a short link in the sidebar for each section', () => {
  expect([...at('').split('aria-label="Sections"')[1].split('</nav>')[0].matchAll(/<button>([^<]+)<\/button>/g)].map((m) => m[1])).toEqual(['Costs', 'Time', 'Setup and ROI', 'Ontology', 'Fixed costs', 'Price shocks', 'Historical prices', 'CA prices', 'Bottlenecks', 'Decisions'])
})

it('links to both pages and the code from the shop, at the bottom of the sidebar', () => {
  expect(at('')).toMatch(/Buying<\/span>.*<a href="#writeup">Writeup<\/a><a href="#predictions">Predictions<\/a><a href="https:\/\/github.com\/spencer-gordo22\/bottleneck">Code on GitHub<\/a><\/nav><\/aside>/)
  expect(at('#nope')).toContain('Who are you?')
})
