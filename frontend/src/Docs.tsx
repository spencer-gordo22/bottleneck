// WRITEUP.md and predictions.md on the page. The files themselves are read when the page is built: edit them, then deploy.
import { useEffect } from 'react'
import { marked } from 'marked'

/** our own markdown files only: whatever html is in them goes on the page as it is */
const Markdown = ({ text }: { text: string }) => (
  <div className="doc" dangerouslySetInnerHTML={{ __html: marked.parse(text, { async: false }) }} />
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
