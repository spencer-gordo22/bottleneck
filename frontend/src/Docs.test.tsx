// made-up text, plus the real files. renders to plain html with react-dom/server: no browser or extra test library
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import writeup from '../../WRITEUP.md?raw'
import { WriteupSummary } from './Docs'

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
