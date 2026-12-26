// WRITEUP.md and predictions.md on the page. The files themselves are read when the page is built: edit them, then deploy.
import { useEffect } from 'react'
import { Marked, type Tokens } from 'marked'

// a web page, an email or a place on this site. an allowlist: browsers also read javascript&colon; as javascript:
const SAFE = /^(https?:|mailto:|#|[\w./-]*([?#]|$))/i
/** false = shown as usual; any other link or picture stays the text it was typed as */
const orText = ({ href, raw }: Tokens.Link | Tokens.Image) => !SAFE.test(href) && raw.replaceAll('&', '&amp;').replaceAll('<', '&lt;')

const markdown = new Marked({
  // html is never read as html, so it shows as text. a renderer for it isn't enough: after a <pre>, marked stops escaping
  tokenizer: { html: () => undefined, tag: () => undefined },
  renderer: {
    link: orText,
    image: orText,
    /** more than 12 words fold up behind the first 5 (index.css: only on a phone). the words are cut from the finished, escaped html, its tags taken out */
    tablecell({ header, align, tokens }) {
      const html = this.parser.parseInline(tokens)
      const words = html.replace(/<[^>]*>/g, '').split(' ')
      return !header && words.length > 12 && `<td${align ? ` align="${align}"` : ''}><details><summary><span>${words.slice(0, 5).join(' ')}…</span></summary>${html}</details></td>`
    },
  },
})

const Markdown = ({ text }: { text: string }) => (
  <div className="doc" dangerouslySetInnerHTML={{ __html: markdown.parse(text, { async: false }) }} />
)

/** a whole file as its own page, in place of the shop */
export function DocPage({ text }: { text: string }) {
  useEffect(() => {
    window.scrollTo(0, 0) // in braces: newer chrome returns a promise, which react would call as the cleanup
  }, [text])
  return (
    <main className="main">
      <a className="back" href="#">← Back to the shop</a>
      <Markdown text={text} />
    </main>
  )
}
