// made-up text, plus the real files. renders to plain html with react-dom/server: no browser or extra test library
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import predictions from '../../predictions.md?raw'
import writeup from '../../WRITEUP.md?raw'
import App from './App'
import { WriteupSummary } from './Docs'

afterEach(() => vi.unstubAllGlobals())
const at = (hash: string) => (vi.stubGlobal('location', { hash }), renderToStaticMarkup(<App />))

it('shows only the summary section, and nothing when there is none', () => {
  const html = (text: string) => renderToStaticMarkup(<WriteupSummary text={text} />)
  expect(html('# Title\n\n## Summary\nBuy *them*.\n\n### Why\nCheaper.\n\n## Next\nLater.')).toBe(
    '<div class="doc small"><p>Buy <em>them</em>.</p>\n<h3>Why</h3>\n<p>Cheaper.</p>\n</div>')
  expect(html('## Summary\r\nLast one.\r\n')).toContain('<p>Last one.</p>') // the end of the file ends it too
  for (const none of ['', '# Title\n\n## Next\nLater.', '## Summary\n\n## Next\nLater.', '## Summary of costs\nNo.'])
    expect(html(none)).toBe('')
})

it('reads the summary from WRITEUP.md', () => {
  expect(renderToStaticMarkup(<WriteupSummary />)).toBe(renderToStaticMarkup(<WriteupSummary text={writeup} />))
})

it.each([['#writeup', writeup], ['#predictions', predictions]])('opens %s as a page with a way back', (hash, file) => {
  const html = at(hash)
  expect(html).toContain('<a href="#">← Back to the shop</a>')
  for (const [tag, line] of [['<h1>', /^# /gm], ['<h2>', /^## /gm]] as const) // every heading in the file is there
    expect(html.split(tag)).toHaveLength((file.match(line)?.length ?? 0) + 1)
  expect(html).not.toContain('Who are you?')
})

it('links to both pages and the code from the shop, at the bottom of the sidebar', () => {
  expect(at('')).toMatch(/Buying<\/span>.*<a href="#writeup">Writeup<\/a><a href="#predictions">Predictions<\/a><a href="https:\/\/github.com\/spencer-gordo22\/bottleneck">Code on GitHub<\/a><\/nav><\/aside>/)
  expect(at('#nope')).toContain('Who are you?')
})
