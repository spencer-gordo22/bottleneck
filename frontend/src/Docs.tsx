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
  renderer: { link: orText, image: orText },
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
